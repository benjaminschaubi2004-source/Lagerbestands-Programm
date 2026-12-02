import crypto from "node:crypto";
import { Pool, PoolClient } from "pg";
import { getRawPrimaryPool } from "@/lib/db";

// ============================================================================
// Unveränderlicher Master-Schlüssel (nur als SHA-256-Hash mit Salt gespeichert)
// Kann weder über die UI noch über Admin-Funktionen geändert oder angezeigt werden.
// ============================================================================
const MASTER_KEY_SALT = "lagerliste-master-key-v1::";
const MASTER_KEY_SHA256 =
  "f2389b3e24a1e2062c9599a32abe1f06e8fff6b6835573fd71bbb9c47ef5044c";

export function verifyBackupMasterKey(input: string): boolean {
  try {
    const cleaned = (input || "").trim();
    if (!cleaned) return false;
    const candidateHash = crypto
      .createHash("sha256")
      .update(`${MASTER_KEY_SALT}${cleaned}`)
      .digest();
    const expectedHash = Buffer.from(MASTER_KEY_SHA256, "hex");
    if (candidateHash.length !== expectedHash.length) return false;
    return crypto.timingSafeEqual(candidateHash, expectedHash);
  } catch {
    return false;
  }
}

// ============================================================================
// Typen & Globaler Zustand (überlebt Hot-Reloads und bündelt parallele Syncs)
// ============================================================================
export interface BackupStatusInfo {
  configured: boolean;
  sameAsPrimary: boolean;
  enabled: boolean;
  isSyncing: boolean;
  lastSyncAt: string | null;
  lastSyncStatus: string | null;
  lastSyncError: string | null;
  lastSyncSummary: Record<string, number> | null;
  disabledBy: string | null;
  disabledAt: string | null;
  targetHostHint: string | null;
}

const globalForBackup = globalThis as unknown as {
  backupPool?: Pool;
  backupPoolUrl?: string;
  backupSchemaReady?: boolean;
  backupConfigTableReady?: boolean;
  backupSyncTimer?: ReturnType<typeof setTimeout> | null;
  backupSyncRunning?: boolean;
  backupPendingResync?: boolean;
};

function getNormalizedUrl(raw?: string): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/\[|\]/g, "");
  return cleaned || null;
}

export function getBackupConnectionString(): string | null {
  return (
    getNormalizedUrl(process.env.BACKUP_DIRECT_URL) ||
    getNormalizedUrl(process.env.BACKUP_DATABASE_URL)
  );
}

export function isBackupSameAsPrimary(): boolean {
  const backupUrl = getBackupConnectionString();
  const primaryUrl =
    getNormalizedUrl(process.env.DIRECT_URL) ||
    getNormalizedUrl(process.env.DATABASE_URL);
  if (!backupUrl || !primaryUrl) return false;
  const stripQuery = (u: string) => u.split("?")[0].trim();
  return stripQuery(backupUrl) === stripQuery(primaryUrl);
}

export function getTargetHostHint(): string | null {
  const backupUrl = getBackupConnectionString();
  if (!backupUrl) return null;
  try {
    const parsed = new URL(backupUrl);
    return `${parsed.hostname}${parsed.port ? `:${parsed.port}` : ""}`;
  } catch {
    return "Konfiguriert";
  }
}

export function getBackupDbPool(): Pool | null {
  const connectionString = getBackupConnectionString();
  if (!connectionString || isBackupSameAsPrimary()) {
    return null;
  }

  if (globalForBackup.backupPool && globalForBackup.backupPoolUrl === connectionString) {
    return globalForBackup.backupPool;
  }

  const pool = new Pool({
    connectionString,
    max: 5,
    connectionTimeoutMillis: 15000,
    idleTimeoutMillis: 30000,
    ssl:
      connectionString.includes("supabase.co") ||
      connectionString.includes("pooler.supabase.com") ||
      connectionString.includes("sslmode=require")
        ? { rejectUnauthorized: false }
        : undefined,
  });

  globalForBackup.backupPool = pool;
  globalForBackup.backupPoolUrl = connectionString;
  globalForBackup.backupSchemaReady = false;
  return pool;
}

// ============================================================================
// Persistente Backup-Konfiguration in der Haupt-Datenbank ("BackupConfig")
// ============================================================================
export async function ensureBackupConfigTable(): Promise<void> {
  if (globalForBackup.backupConfigTableReady) return;
  const primaryPool = getRawPrimaryPool();
  await primaryPool.query(`
    CREATE TABLE IF NOT EXISTS "BackupConfig" (
      "id" INTEGER PRIMARY KEY DEFAULT 1,
      "enabled" BOOLEAN NOT NULL DEFAULT true,
      "lastSyncAt" TIMESTAMP(3),
      "lastSyncStatus" TEXT,
      "lastSyncError" TEXT,
      "lastSyncSummary" TEXT,
      "disabledBy" TEXT,
      "disabledAt" TIMESTAMP(3),
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);
  await primaryPool.query(`
    INSERT INTO "BackupConfig" ("id", "enabled")
    VALUES (1, true)
    ON CONFLICT ("id") DO NOTHING;
  `);
  globalForBackup.backupConfigTableReady = true;
}

export async function getBackupConfigRow(): Promise<{
  enabled: boolean;
  lastSyncAt: Date | null;
  lastSyncStatus: string | null;
  lastSyncError: string | null;
  lastSyncSummary: Record<string, number> | null;
  disabledBy: string | null;
  disabledAt: Date | null;
}> {
  await ensureBackupConfigTable();
  const primaryPool = getRawPrimaryPool();
  const res = await primaryPool.query(`SELECT * FROM "BackupConfig" WHERE "id" = 1`);
  const row = res.rows[0];
  let parsedSummary: Record<string, number> | null = null;
  if (row?.lastSyncSummary) {
    try {
      parsedSummary = JSON.parse(row.lastSyncSummary);
    } catch {
      parsedSummary = null;
    }
  }
  return {
    enabled: row ? Boolean(row.enabled) : true,
    lastSyncAt: row?.lastSyncAt ? new Date(row.lastSyncAt) : null,
    lastSyncStatus: row?.lastSyncStatus ?? null,
    lastSyncError: row?.lastSyncError ?? null,
    lastSyncSummary: parsedSummary,
    disabledBy: row?.disabledBy ?? null,
    disabledAt: row?.disabledAt ? new Date(row.disabledAt) : null,
  };
}

export async function getBackupStatusInternal(): Promise<BackupStatusInfo> {
  const sameAsPrimary = isBackupSameAsPrimary();
  const configured = Boolean(getBackupConnectionString()) && !sameAsPrimary;
  const row = await getBackupConfigRow();

  return {
    configured,
    sameAsPrimary,
    enabled: row.enabled,
    isSyncing: Boolean(globalForBackup.backupSyncRunning),
    lastSyncAt: row.lastSyncAt ? row.lastSyncAt.toISOString() : null,
    lastSyncStatus: configured
      ? row.enabled
        ? row.lastSyncStatus || "BEREIT"
        : "DISABLED"
      : "UNCONFIGURED",
    lastSyncError: row.lastSyncError,
    lastSyncSummary: row.lastSyncSummary,
    disabledBy: row.disabledBy,
    disabledAt: row.disabledAt ? row.disabledAt.toISOString() : null,
    targetHostHint: getTargetHostHint(),
  };
}

export async function setBackupEnabledState(
  enabled: boolean,
  actorName?: string | null
): Promise<void> {
  await ensureBackupConfigTable();
  const primaryPool = getRawPrimaryPool();
  if (enabled) {
    await primaryPool.query(
      `UPDATE "BackupConfig"
       SET "enabled" = true,
           "disabledBy" = NULL,
           "disabledAt" = NULL,
           "lastSyncStatus" = 'BEREIT',
           "lastSyncError" = NULL,
           "updatedAt" = NOW()
       WHERE "id" = 1`
    );
  } else {
    if (globalForBackup.backupSyncTimer) {
      clearTimeout(globalForBackup.backupSyncTimer);
      globalForBackup.backupSyncTimer = null;
    }
    globalForBackup.backupPendingResync = false;
    await primaryPool.query(
      `UPDATE "BackupConfig"
       SET "enabled" = false,
           "disabledBy" = $1,
           "disabledAt" = NOW(),
           "lastSyncStatus" = 'DISABLED',
           "updatedAt" = NOW()
       WHERE "id" = 1`,
      [actorName || "Admin"]
    );
  }
}

// ============================================================================
// Tabellen-Definitionen für das 2. Supabase-Projekt (Reihenfolge nach FKs)
// ============================================================================
interface MirrorTableDef {
  name: string;
  columns: string[];
}

const MIRROR_TABLES: MirrorTableDef[] = [
  {
    name: "User",
    columns: ["id", "username", "name", "password", "role", "createdAt", "updatedAt"],
  },
  {
    name: "Groesse",
    columns: ["id", "name", "createdAt", "updatedAt"],
  },
  {
    name: "Material",
    columns: [
      "id",
      "name",
      "hersteller",
      "beschreibung",
      "kategorie",
      "einheit",
      "createdAt",
      "updatedAt",
    ],
  },
  {
    name: "MaterialVariante",
    columns: [
      "id",
      "artikelnummer",
      "mindestbestand",
      "istBestand",
      "url",
      "isBestellt",
      "bestelltAm",
      "bestelltMenge",
      "bestelltNotiz",
      "materialId",
      "groesseId",
      "createdAt",
      "updatedAt",
    ],
  },
  {
    name: "Buchung",
    columns: [
      "id",
      "typ",
      "menge",
      "bestandVorher",
      "bestandNachher",
      "varianteId",
      "createdAt",
    ],
  },
  {
    name: "ActivityLog",
    columns: [
      "id",
      "bereich",
      "aktion",
      "beschreibung",
      "username",
      "userRole",
      "userId",
      "details",
      "createdAt",
    ],
  },
  {
    name: "Auto",
    columns: [
      "id",
      "name",
      "kennzeichen",
      "modell",
      "defekte",
      "tuevTermin",
      "anmerkungen",
      "kilometerstand",
      "status",
      "createdAt",
      "updatedAt",
    ],
  },
  {
    name: "Meldung",
    columns: [
      "id",
      "titel",
      "kategorie",
      "nachricht",
      "bereich",
      "absenderName",
      "prioritaet",
      "status",
      "antwort",
      "createdAt",
      "updatedAt",
    ],
  },
  {
    name: "WebLink",
    columns: [
      "id",
      "titel",
      "url",
      "beschreibung",
      "kategorie",
      "icon",
      "createdAt",
      "updatedAt",
    ],
  },
  {
    name: "MonteurNotiz",
    columns: [
      "id",
      "titel",
      "inhalt",
      "kommission",
      "baustelle",
      "materialName",
      "monteurName",
      "bereich",
      "anOfficeGesendet",
      "gesendetAm",
      "officeGeloescht",
      "fotoUrl",
      "erledigt",
      "prioritaet",
      "farbcode",
      "createdAt",
      "updatedAt",
    ],
  },
];

async function ensureBackupSchema(client: PoolClient): Promise<void> {
  if (globalForBackup.backupSchemaReady) return;

  await client.query(`
    CREATE TABLE IF NOT EXISTS "User" (
      "id" SERIAL PRIMARY KEY,
      "username" TEXT NOT NULL UNIQUE,
      "name" TEXT NOT NULL,
      "password" TEXT NOT NULL,
      "role" TEXT NOT NULL,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS "ActivityLog" (
      "id" SERIAL PRIMARY KEY,
      "bereich" TEXT NOT NULL,
      "aktion" TEXT NOT NULL,
      "beschreibung" TEXT NOT NULL,
      "username" TEXT NOT NULL,
      "userRole" TEXT NOT NULL,
      "userId" INTEGER REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
      "details" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS "Groesse" (
      "id" SERIAL PRIMARY KEY,
      "name" TEXT NOT NULL UNIQUE,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS "Material" (
      "id" SERIAL PRIMARY KEY,
      "name" TEXT NOT NULL UNIQUE,
      "hersteller" TEXT,
      "beschreibung" TEXT,
      "kategorie" TEXT DEFAULT 'STANDARD',
      "einheit" TEXT DEFAULT 'Stk.',
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS "MaterialVariante" (
      "id" SERIAL PRIMARY KEY,
      "artikelnummer" TEXT NOT NULL UNIQUE,
      "mindestbestand" INTEGER NOT NULL DEFAULT 0,
      "istBestand" INTEGER NOT NULL DEFAULT 0,
      "url" TEXT,
      "isBestellt" BOOLEAN NOT NULL DEFAULT false,
      "bestelltAm" TIMESTAMP(3),
      "bestelltMenge" INTEGER,
      "bestelltNotiz" TEXT,
      "materialId" INTEGER NOT NULL REFERENCES "Material"("id") ON DELETE CASCADE ON UPDATE CASCADE,
      "groesseId" INTEGER NOT NULL REFERENCES "Groesse"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE ("materialId", "groesseId")
    );

    CREATE TABLE IF NOT EXISTS "Buchung" (
      "id" SERIAL PRIMARY KEY,
      "typ" TEXT NOT NULL,
      "menge" INTEGER NOT NULL,
      "bestandVorher" INTEGER NOT NULL,
      "bestandNachher" INTEGER NOT NULL,
      "varianteId" INTEGER NOT NULL REFERENCES "MaterialVariante"("id") ON DELETE CASCADE ON UPDATE CASCADE,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS "Auto" (
      "id" SERIAL PRIMARY KEY,
      "name" TEXT NOT NULL,
      "kennzeichen" TEXT,
      "modell" TEXT,
      "defekte" TEXT,
      "tuevTermin" TIMESTAMP(3),
      "anmerkungen" TEXT,
      "kilometerstand" INTEGER,
      "status" TEXT NOT NULL DEFAULT 'BEREIT',
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS "Meldung" (
      "id" SERIAL PRIMARY KEY,
      "titel" TEXT NOT NULL,
      "kategorie" TEXT NOT NULL,
      "nachricht" TEXT NOT NULL,
      "bereich" TEXT NOT NULL,
      "absenderName" TEXT NOT NULL,
      "prioritaet" TEXT NOT NULL DEFAULT 'NORMAL',
      "status" TEXT NOT NULL DEFAULT 'OFFEN',
      "antwort" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS "WebLink" (
      "id" SERIAL PRIMARY KEY,
      "titel" TEXT NOT NULL,
      "url" TEXT NOT NULL,
      "beschreibung" TEXT,
      "kategorie" TEXT DEFAULT 'Allgemein',
      "icon" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS "MonteurNotiz" (
      "id" SERIAL PRIMARY KEY,
      "titel" TEXT NOT NULL,
      "inhalt" TEXT NOT NULL,
      "kommission" TEXT,
      "baustelle" TEXT,
      "materialName" TEXT,
      "monteurName" TEXT NOT NULL DEFAULT 'Monteur',
      "bereich" TEXT DEFAULT 'MONTEUR',
      "anOfficeGesendet" BOOLEAN NOT NULL DEFAULT false,
      "gesendetAm" TIMESTAMP(3),
      "officeGeloescht" BOOLEAN NOT NULL DEFAULT false,
      "fotoUrl" TEXT,
      "erledigt" BOOLEAN NOT NULL DEFAULT false,
      "prioritaet" TEXT NOT NULL DEFAULT 'NORMAL',
      "farbcode" TEXT DEFAULT 'YELLOW',
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // Sicherstellen, dass alle neueren Spalten vorhanden sind, falls Tabellen bereits existierten
  await client.query(`
    ALTER TABLE "Material" ADD COLUMN IF NOT EXISTS "kategorie" TEXT DEFAULT 'STANDARD';
    ALTER TABLE "Material" ADD COLUMN IF NOT EXISTS "einheit" TEXT DEFAULT 'Stk.';
    ALTER TABLE "MaterialVariante" ADD COLUMN IF NOT EXISTS "url" TEXT;
    ALTER TABLE "MaterialVariante" ADD COLUMN IF NOT EXISTS "isBestellt" BOOLEAN NOT NULL DEFAULT false;
    ALTER TABLE "MaterialVariante" ADD COLUMN IF NOT EXISTS "bestelltAm" TIMESTAMP(3);
    ALTER TABLE "MaterialVariante" ADD COLUMN IF NOT EXISTS "bestelltMenge" INTEGER;
    ALTER TABLE "MaterialVariante" ADD COLUMN IF NOT EXISTS "bestelltNotiz" TEXT;
    ALTER TABLE "MonteurNotiz" ADD COLUMN IF NOT EXISTS "kommission" TEXT;
    ALTER TABLE "MonteurNotiz" ADD COLUMN IF NOT EXISTS "baustelle" TEXT;
    ALTER TABLE "MonteurNotiz" ADD COLUMN IF NOT EXISTS "materialName" TEXT;
    ALTER TABLE "MonteurNotiz" ADD COLUMN IF NOT EXISTS "bereich" TEXT DEFAULT 'MONTEUR';
    ALTER TABLE "MonteurNotiz" ADD COLUMN IF NOT EXISTS "anOfficeGesendet" BOOLEAN NOT NULL DEFAULT false;
    ALTER TABLE "MonteurNotiz" ADD COLUMN IF NOT EXISTS "gesendetAm" TIMESTAMP(3);
    ALTER TABLE "MonteurNotiz" ADD COLUMN IF NOT EXISTS "officeGeloescht" BOOLEAN NOT NULL DEFAULT false;
    ALTER TABLE "MonteurNotiz" ADD COLUMN IF NOT EXISTS "fotoUrl" TEXT;
    ALTER TABLE "MonteurNotiz" ADD COLUMN IF NOT EXISTS "erledigt" BOOLEAN NOT NULL DEFAULT false;
    ALTER TABLE "MonteurNotiz" ADD COLUMN IF NOT EXISTS "prioritaet" TEXT NOT NULL DEFAULT 'NORMAL';
    ALTER TABLE "MonteurNotiz" ADD COLUMN IF NOT EXISTS "farbcode" TEXT DEFAULT 'YELLOW';
  `);

  globalForBackup.backupSchemaReady = true;
}

async function fetchTableRows(
  primaryPool: Pool,
  table: MirrorTableDef
): Promise<{ columns: string[]; rows: any[] }> {
  try {
    const colRes = await primaryPool.query(
      `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`,
      [table.name]
    );
    const existingCols = new Set(colRes.rows.map((r: any) => r.column_name));
    if (existingCols.size === 0) {
      return { columns: [], rows: [] };
    }
    const cols = table.columns.filter((c) => existingCols.has(c));
    if (cols.length === 0) {
      return { columns: [], rows: [] };
    }
    const selectList = cols.map((c) => `"${c}"`).join(", ");
    const dataRes = await primaryPool.query(
      `SELECT ${selectList} FROM "${table.name}" ORDER BY "id" ASC`
    );
    return { columns: cols, rows: dataRes.rows };
  } catch (err) {
    console.warn(`[BackupSync] Tabelle "${table.name}" konnte nicht gelesen werden:`, err);
    return { columns: [], rows: [] };
  }
}

async function insertBatch(
  client: PoolClient,
  tableName: string,
  columns: string[],
  rows: any[]
): Promise<void> {
  if (rows.length === 0 || columns.length === 0) return;

  // Bei Tabellen mit Fotos (MonteurNotiz) kleinere Batches wegen Base64-Größe
  const batchSize = tableName === "MonteurNotiz" ? 10 : 100;
  const colList = columns.map((c) => `"${c}"`).join(", ");

  for (let i = 0; i < rows.length; i += batchSize) {
    const chunk = rows.slice(i, i + batchSize);
    const values: any[] = [];
    const placeholders: string[] = [];

    chunk.forEach((row) => {
      const rowPlaceholders: string[] = [];
      columns.forEach((col) => {
        values.push(row[col] ?? null);
        rowPlaceholders.push(`$${values.length}`);
      });
      placeholders.push(`(${rowPlaceholders.join(", ")})`);
    });

    await client.query(
      `INSERT INTO "${tableName}" (${colList}) VALUES ${placeholders.join(", ")}`,
      values
    );
  }
}

// ============================================================================
// Haupt-Sync-Funktion: Spiegelt komplette Haupt-DB atomar ins 2. Supabase-Projekt
// ============================================================================
export async function runFullBackupSync(forceEvenIfDisabled = false): Promise<{
  success: boolean;
  summary?: Record<string, number>;
  error?: string;
}> {
  if (isBackupSameAsPrimary()) {
    return {
      success: false,
      error: "BACKUP_DATABASE_URL darf nicht identisch mit der Haupt-Datenbank sein.",
    };
  }

  const backupPool = getBackupDbPool();
  if (!backupPool) {
    return {
      success: false,
      error: "BACKUP_DATABASE_URL ist in der .env noch nicht konfiguriert.",
    };
  }

  const config = await getBackupConfigRow();
  if (!config.enabled && !forceEvenIfDisabled) {
    return { success: false, error: "Live-Backup ist deaktiviert." };
  }

  if (globalForBackup.backupSyncRunning) {
    globalForBackup.backupPendingResync = true;
    return { success: true };
  }

  globalForBackup.backupSyncRunning = true;
  globalForBackup.backupPendingResync = false;

  const primaryPool = getRawPrimaryPool();

  try {
    // 1. Alle Tabellen aus der Haupt-Datenbank auslesen
    const snapshots = new Map<string, { columns: string[]; rows: any[] }>();
    const summary: Record<string, number> = {};

    for (const table of MIRROR_TABLES) {
      const data = await fetchTableRows(primaryPool, table);
      snapshots.set(table.name, data);
      summary[table.name] = data.rows.length;
    }

    // 2. Atomare Transaktion auf dem 2. Supabase-Projekt
    const client = await backupPool.connect();
    try {
      await ensureBackupSchema(client);
      await client.query("BEGIN");

      await client.query(`
        TRUNCATE TABLE
          "Buchung",
          "ActivityLog",
          "MaterialVariante",
          "Material",
          "Groesse",
          "User",
          "Auto",
          "Meldung",
          "WebLink",
          "MonteurNotiz"
        RESTART IDENTITY CASCADE;
      `);

      for (const table of MIRROR_TABLES) {
        const snap = snapshots.get(table.name);
        if (snap && snap.rows.length > 0) {
          await insertBatch(client, table.name, snap.columns, snap.rows);
        }
        // Serial-Sequenz auf den höchsten ID-Wert synchronisieren
        await client.query(
          `SELECT setval(pg_get_serial_sequence('"${table.name}"', 'id'), COALESCE((SELECT MAX("id") FROM "${table.name}"), 1), (SELECT COUNT(*) > 0 FROM "${table.name}"));`
        );
      }

      await client.query("COMMIT");
    } catch (txErr) {
      try {
        await client.query("ROLLBACK");
      } catch {}
      throw txErr;
    } finally {
      client.release();
    }

    // 3. Erfolg in BackupConfig festhalten
    await ensureBackupConfigTable();
    await primaryPool.query(
      `UPDATE "BackupConfig"
       SET "lastSyncAt" = NOW(),
           "lastSyncStatus" = 'OK',
           "lastSyncError" = NULL,
           "lastSyncSummary" = $1,
           "updatedAt" = NOW()
       WHERE "id" = 1`,
      [JSON.stringify(summary)]
    );

    return { success: true, summary };
  } catch (err: any) {
    const errMsg = err?.message || "Unbekannter Fehler bei der Backup-Synchronisation";
    console.error("[BackupSync] Fehler beim Spiegeln auf 2. Supabase-Projekt:", errMsg);
    try {
      await ensureBackupConfigTable();
      await primaryPool.query(
        `UPDATE "BackupConfig"
         SET "lastSyncStatus" = 'ERROR',
             "lastSyncError" = $1,
             "updatedAt" = NOW()
         WHERE "id" = 1`,
        [errMsg.slice(0, 500)]
      );
    } catch {}
    return { success: false, error: errMsg };
  } finally {
    globalForBackup.backupSyncRunning = false;
    if (globalForBackup.backupPendingResync) {
      globalForBackup.backupPendingResync = false;
      scheduleBackupSync();
    }
  }
}

// ============================================================================
// Debounced Hintergrund-Trigger (wird nach jeder Schreiboperation aufgerufen)
// ============================================================================
export function scheduleBackupSync(): void {
  if (!getBackupConnectionString() || isBackupSameAsPrimary()) {
    return;
  }

  if (globalForBackup.backupSyncRunning) {
    globalForBackup.backupPendingResync = true;
    return;
  }

  if (globalForBackup.backupSyncTimer) {
    clearTimeout(globalForBackup.backupSyncTimer);
  }

  globalForBackup.backupSyncTimer = setTimeout(() => {
    globalForBackup.backupSyncTimer = null;
    void runFullBackupSync(false).catch((err) => {
      console.error("[BackupSync] Hintergrund-Sync fehlgeschlagen:", err);
    });
  }, 1000);
}
