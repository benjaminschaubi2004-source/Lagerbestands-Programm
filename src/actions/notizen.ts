"use server";

import { db, getDbPool } from "@/lib/db";
import { revalidatePath } from "next/cache";

export interface MonteurNotizItem {
  id: number;
  titel: string;
  inhalt: string;
  kommission: string | null;
  baustelle: string | null;
  materialName: string | null;
  monteurName: string;
  bereich: "MONTEUR" | "OFFICE" | string;
  erledigt: boolean;
  prioritaet: "NORMAL" | "WICHTIG" | "DRINGEND" | string;
  farbcode: "YELLOW" | "BLUE" | "GREEN" | "ROSE" | "PURPLE" | string;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateMonteurNotizInput {
  titel: string;
  inhalt: string;
  kommission?: string | null;
  baustelle?: string | null;
  materialName?: string | null;
  monteurName?: string | null;
  bereich?: "MONTEUR" | "OFFICE" | string;
  prioritaet?: "NORMAL" | "WICHTIG" | "DRINGEND" | string;
  farbcode?: "YELLOW" | "BLUE" | "GREEN" | "ROSE" | "PURPLE" | string;
}

export interface UpdateMonteurNotizInput {
  titel?: string;
  inhalt?: string;
  kommission?: string | null;
  baustelle?: string | null;
  materialName?: string | null;
  prioritaet?: "NORMAL" | "WICHTIG" | "DRINGEND" | string;
  farbcode?: "YELLOW" | "BLUE" | "GREEN" | "ROSE" | "PURPLE" | string;
  erledigt?: boolean;
}

function mapRowToNotiz(row: any): MonteurNotizItem {
  return {
    id: row.id,
    titel: row.titel,
    inhalt: row.inhalt,
    kommission: row.kommission ?? null,
    baustelle: row.baustelle ?? null,
    materialName: row.materialName ?? null,
    monteurName: row.monteurName || "Monteur",
    bereich: row.bereich || "MONTEUR",
    erledigt: Boolean(row.erledigt),
    prioritaet: row.prioritaet || "NORMAL",
    farbcode: row.farbcode || "YELLOW",
    createdAt: new Date(row.createdAt),
    updatedAt: new Date(row.updatedAt),
  };
}

/**
 * Stellt sicher, dass die Tabelle "MonteurNotiz" in PostgreSQL existiert
 * und entfernt alle bisherigen Notiz-Einträge aus dem ActivityLog, da Notizen streng privat sind.
 */
export async function ensureMonteurNotizTable(): Promise<void> {
  const pool = getDbPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS "MonteurNotiz" (
      "id" SERIAL PRIMARY KEY,
      "titel" TEXT NOT NULL,
      "inhalt" TEXT NOT NULL,
      "kommission" TEXT,
      "baustelle" TEXT,
      "materialName" TEXT,
      "monteurName" TEXT NOT NULL DEFAULT 'Monteur',
      "bereich" TEXT NOT NULL DEFAULT 'MONTEUR',
      "erledigt" BOOLEAN NOT NULL DEFAULT false,
      "prioritaet" TEXT NOT NULL DEFAULT 'NORMAL',
      "farbcode" TEXT DEFAULT 'YELLOW',
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // Falls die Tabelle bereits existierte, Spalte 'bereich' nachrüsten
  try {
    await pool.query(`
      ALTER TABLE "MonteurNotiz" ADD COLUMN IF NOT EXISTS "bereich" TEXT DEFAULT 'MONTEUR';
    `);
  } catch {}

  // Bereinigung: Notizen sind privat und gehören nicht ins ActivityLog
  try {
    await pool.query(`DELETE FROM "ActivityLog" WHERE "aktion" LIKE 'NOTIZ_%';`);
  } catch {}
}

/**
 * Alle Notizen abrufen (optional nach Bereich: "MONTEUR" oder "OFFICE")
 */
export async function getMonteurNotizen(bereich?: "MONTEUR" | "OFFICE" | string): Promise<MonteurNotizItem[]> {
  try {
    await ensureMonteurNotizTable();
  } catch (err) {
    console.warn("Hinweis beim Sicherstellen der Notizen-Tabelle:", err);
  }

  try {
    if ((db as any)?.monteurNotiz?.findMany) {
      const whereClause: any = {};
      if (bereich && bereich !== "ALL") {
        whereClause.OR = [
          { bereich },
          ...(bereich === "MONTEUR" ? [{ bereich: null }] : []),
        ];
      }

      const list = await (db as any).monteurNotiz.findMany({
        where: whereClause,
        orderBy: [{ erledigt: "asc" }, { createdAt: "desc" }],
      });
      return list;
    }
  } catch (error) {
    console.warn("Prisma db.monteurNotiz noch nicht initialisiert, nutze Pool-Fallback:", error);
  }

  try {
    const pool = getDbPool();
    let query = 'SELECT * FROM "MonteurNotiz"';
    const params: any[] = [];

    if (bereich && bereich !== "ALL") {
      query += ' WHERE "bereich" = $1 OR ("bereich" IS NULL AND $1 = \'MONTEUR\')';
      params.push(bereich);
    }

    query += ' ORDER BY "erledigt" ASC, "createdAt" DESC';
    const res = await pool.query(query, params);
    return res.rows.map(mapRowToNotiz);
  } catch (err) {
    console.error("Fehler beim Laden der Notizen aus Postgres:", err);
    return [];
  }
}

/**
 * Neue Notiz erstellen (KEIN Audit-Log, streng privat)
 */
export async function createMonteurNotiz(
  input: CreateMonteurNotizInput
): Promise<{ success: boolean; notiz?: MonteurNotizItem; error?: string }> {
  const trimmedTitel = input.titel?.trim() || "Notiz";
  const trimmedInhalt = input.inhalt?.trim();

  if (!trimmedInhalt) {
    return { success: false, error: "Der Notiztext darf nicht leer sein." };
  }

  const kommission = input.kommission?.trim() || null;
  const baustelle = input.baustelle?.trim() || null;
  const materialName = input.materialName?.trim() || null;
  const monteurName = input.monteurName?.trim() || "Monteur";
  const bereich = input.bereich?.trim() || "MONTEUR";
  const prioritaet = input.prioritaet?.trim() || "NORMAL";
  const farbcode = input.farbcode?.trim() || "YELLOW";

  try {
    await ensureMonteurNotizTable();
    let created: MonteurNotizItem;

    if ((db as any)?.monteurNotiz?.create) {
      created = await (db as any).monteurNotiz.create({
        data: {
          titel: trimmedTitel,
          inhalt: trimmedInhalt,
          kommission,
          baustelle,
          materialName,
          monteurName,
          bereich,
          erledigt: false,
          prioritaet,
          farbcode,
        },
      });
    } else {
      const pool = getDbPool();
      const res = await pool.query(
        `INSERT INTO "MonteurNotiz" 
         ("titel", "inhalt", "kommission", "baustelle", "materialName", "monteurName", "bereich", "erledigt", "prioritaet", "farbcode", "createdAt", "updatedAt")
         VALUES ($1, $2, $3, $4, $5, $6, $7, false, $8, $9, NOW(), NOW())
         RETURNING *`,
        [trimmedTitel, trimmedInhalt, kommission, baustelle, materialName, monteurName, bereich, prioritaet, farbcode]
      );
      created = mapRowToNotiz(res.rows[0]);
    }

    // HINWEIS: Keine ActivityLog-Einträge für Notizen (private Notizen)!
    revalidatePath("/monteur");
    revalidatePath("/techniker");
    revalidatePath("/office");
    revalidatePath("/admin");
    revalidatePath("/");

    return { success: true, notiz: created };
  } catch (err: any) {
    console.error("Fehler beim Erstellen der Notiz:", err);
    return { success: false, error: err.message || "Fehler beim Speichern der Notiz." };
  }
}

/**
 * Bestehende Notiz aktualisieren (KEIN Audit-Log)
 */
export async function updateMonteurNotiz(
  id: number,
  input: UpdateMonteurNotizInput
): Promise<{ success: boolean; notiz?: MonteurNotizItem; error?: string }> {
  try {
    await ensureMonteurNotizTable();

    let existing: MonteurNotizItem | null = null;
    if ((db as any)?.monteurNotiz?.findUnique) {
      existing = await (db as any).monteurNotiz.findUnique({ where: { id } });
    } else {
      const pool = getDbPool();
      const res = await pool.query('SELECT * FROM "MonteurNotiz" WHERE "id" = $1', [id]);
      if (res.rows[0]) existing = mapRowToNotiz(res.rows[0]);
    }

    if (!existing) {
      return { success: false, error: "Notiz nicht gefunden." };
    }

    const titel = input.titel !== undefined ? (input.titel.trim() || "Notiz") : existing.titel;
    const inhalt = input.inhalt !== undefined ? input.inhalt.trim() : existing.inhalt;
    if (!inhalt) {
      return { success: false, error: "Der Notiztext darf nicht leer sein." };
    }

    const kommission = input.kommission !== undefined ? (input.kommission?.trim() || null) : existing.kommission;
    const baustelle = input.baustelle !== undefined ? (input.baustelle?.trim() || null) : existing.baustelle;
    const materialName = input.materialName !== undefined ? (input.materialName?.trim() || null) : existing.materialName;
    const prioritaet = input.prioritaet !== undefined ? (input.prioritaet?.trim() || "NORMAL") : existing.prioritaet;
    const farbcode = input.farbcode !== undefined ? (input.farbcode?.trim() || "YELLOW") : existing.farbcode;
    const erledigt = input.erledigt !== undefined ? Boolean(input.erledigt) : existing.erledigt;

    let updated: MonteurNotizItem;

    if ((db as any)?.monteurNotiz?.update) {
      updated = await (db as any).monteurNotiz.update({
        where: { id },
        data: {
          titel,
          inhalt,
          kommission,
          baustelle,
          materialName,
          prioritaet,
          farbcode,
          erledigt,
        },
      });
    } else {
      const pool = getDbPool();
      const res = await pool.query(
        `UPDATE "MonteurNotiz"
         SET "titel" = $1, "inhalt" = $2, "kommission" = $3, "baustelle" = $4, "materialName" = $5,
             "prioritaet" = $6, "farbcode" = $7, "erledigt" = $8, "updatedAt" = NOW()
         WHERE "id" = $9
         RETURNING *`,
        [titel, inhalt, kommission, baustelle, materialName, prioritaet, farbcode, erledigt, id]
      );
      updated = mapRowToNotiz(res.rows[0]);
    }

    // HINWEIS: Keine ActivityLog-Einträge für Notizen (private Notizen)!
    revalidatePath("/monteur");
    revalidatePath("/techniker");
    revalidatePath("/office");
    revalidatePath("/admin");
    revalidatePath("/");

    return { success: true, notiz: updated };
  } catch (err: any) {
    console.error("Fehler beim Aktualisieren der Notiz:", err);
    return { success: false, error: err.message || "Fehler beim Speichern der Änderungen." };
  }
}

/**
 * Status Erledigt umschalten (KEIN Audit-Log)
 */
export async function toggleMonteurNotizErledigt(
  id: number
): Promise<{ success: boolean; erledigt?: boolean; error?: string }> {
  try {
    await ensureMonteurNotizTable();

    let newStatus = false;

    if ((db as any)?.monteurNotiz?.findUnique && (db as any)?.monteurNotiz?.update) {
      const existing = await (db as any).monteurNotiz.findUnique({ where: { id } });
      if (!existing) return { success: false, error: "Notiz nicht gefunden." };
      newStatus = !existing.erledigt;
      await (db as any).monteurNotiz.update({
        where: { id },
        data: { erledigt: newStatus },
      });
    } else {
      const pool = getDbPool();
      const res = await pool.query('SELECT * FROM "MonteurNotiz" WHERE "id" = $1', [id]);
      if (!res.rows[0]) return { success: false, error: "Notiz nicht gefunden." };
      newStatus = !res.rows[0].erledigt;
      await pool.query(
        'UPDATE "MonteurNotiz" SET "erledigt" = $1, "updatedAt" = NOW() WHERE "id" = $2',
        [newStatus, id]
      );
    }

    // HINWEIS: Keine ActivityLog-Einträge für Notizen (private Notizen)!
    revalidatePath("/monteur");
    revalidatePath("/techniker");
    revalidatePath("/office");
    revalidatePath("/admin");
    revalidatePath("/");

    return { success: true, erledigt: newStatus };
  } catch (err: any) {
    console.error("Fehler beim Umschalten des Notizstatus:", err);
    return { success: false, error: err.message || "Fehler beim Umschalten." };
  }
}

/**
 * Notiz löschen (KEIN Audit-Log)
 */
export async function deleteMonteurNotiz(
  id: number
): Promise<{ success: boolean; error?: string }> {
  try {
    await ensureMonteurNotizTable();

    if ((db as any)?.monteurNotiz?.delete) {
      await (db as any).monteurNotiz.delete({ where: { id } });
    } else {
      const pool = getDbPool();
      await pool.query('DELETE FROM "MonteurNotiz" WHERE "id" = $1', [id]);
    }

    // HINWEIS: Keine ActivityLog-Einträge für Notizen (private Notizen)!
    revalidatePath("/monteur");
    revalidatePath("/techniker");
    revalidatePath("/office");
    revalidatePath("/admin");
    revalidatePath("/");

    return { success: true };
  } catch (err: any) {
    console.error("Fehler beim Löschen der Notiz:", err);
    return { success: false, error: err.message || "Fehler beim Löschen der Notiz." };
  }
}
