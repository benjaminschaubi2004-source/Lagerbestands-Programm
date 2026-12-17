"use server";

import { db, getDbPool } from "@/lib/db";
import { getCurrentUser, requireAuth } from "@/lib/auth";
import { revalidatePath } from "next/cache";
import { logActivity } from "@/actions/logs";
import {
  sendAdminMeldungEmailOnce,
  getAdminMailSettingsPublic,
  saveAdminMailSettings,
  sendAdminTestEmail,
  AdminMailSettingsPublic,
  SaveAdminMailSettingsInput,
} from "@/lib/admin-mail";

export interface MeldungItem {
  id: number;
  titel: string;
  kategorie: "IDEE" | "PROBLEM" | "BESCHWERDE" | "SONSTIGES" | string;
  nachricht: string;
  bereich: "MONTEUR" | "OFFICE" | string;
  absenderName: string;
  prioritaet: "NORMAL" | "WICHTIG" | "DRINGEND" | string;
  status: "OFFEN" | "IN_BEARBEITUNG" | "ERLEDIGT" | string;
  antwort: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateMeldungInput {
  titel: string;
  kategorie: "IDEE" | "PROBLEM" | "BESCHWERDE" | "SONSTIGES" | string;
  nachricht: string;
  bereich: "MONTEUR" | "OFFICE" | string;
  absenderName: string;
  prioritaet?: "NORMAL" | "WICHTIG" | "DRINGEND" | string;
}

export interface UpdateMeldungInput {
  status?: "OFFEN" | "IN_BEARBEITUNG" | "ERLEDIGT" | string;
  antwort?: string | null;
}

function mapRowToMeldung(row: any): MeldungItem {
  return {
    id: row.id,
    titel: row.titel,
    kategorie: row.kategorie,
    nachricht: row.nachricht,
    bereich: row.bereich,
    absenderName: row.absenderName,
    prioritaet: row.prioritaet || "NORMAL",
    status: row.status || "OFFEN",
    antwort: row.antwort ?? null,
    createdAt: new Date(row.createdAt),
    updatedAt: new Date(row.updatedAt),
  };
}

/**
 * Stellt sicher, dass die Tabelle "Meldung" in PostgreSQL existiert
 */
export async function ensureMeldungTable(): Promise<void> {
  const pool = getDbPool();
  await pool.query(`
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
  `);
}

/**
 * Alle Meldungen abrufen (neueste zuerst)
 */
export async function getMeldungen(): Promise<MeldungItem[]> {
  const auth = await requireAuth(["ADMIN"]);
  if (!auth.ok) return [];

  try {
    await ensureMeldungTable();
  } catch (err) {
    console.warn("Hinweis beim Sicherstellen der Meldung-Tabelle:", err);
  }

  try {
    if ((db as any)?.meldung?.findMany) {
      const list = await (db as any).meldung.findMany({
        orderBy: [{ createdAt: "desc" }],
      });
      return list;
    }
  } catch (error) {
    console.warn("Prisma db.meldung noch nicht initialisiert, nutze Pool-Fallback:", error);
  }

  try {
    const pool = getDbPool();
    const res = await pool.query('SELECT * FROM "Meldung" ORDER BY "createdAt" DESC');
    return res.rows.map(mapRowToMeldung);
  } catch (err) {
    console.error("Fehler beim Laden der Meldungen aus Postgres:", err);
    return [];
  }
}

/**
 * Neue Meldung erstellen (vom Monteur oder Office)
 */
export async function createMeldung(input: CreateMeldungInput): Promise<{
  success: boolean;
  error?: string;
  meldung?: MeldungItem;
}> {
  const auth = await requireAuth(["TECHNIKER", "MONTEUR", "OFFICE", "ADMIN"]);
  if (!auth.ok) {
    return { success: false, error: auth.error };
  }

  const trimmedTitel = input.titel?.trim();
  const trimmedNachricht = input.nachricht?.trim();
  const trimmedAbsender = input.absenderName?.trim() || "Unbekannt";
  const kategorie = input.kategorie?.trim() || "SONSTIGES";
  const bereich = input.bereich?.trim() || "MONTEUR";
  const prioritaet = input.prioritaet?.trim() || "NORMAL";

  if (!trimmedTitel) {
    return { success: false, error: "Bitte gib einen Titel bzw. Betreff für deine Meldung ein." };
  }
  if (!trimmedNachricht) {
    return { success: false, error: "Bitte beschreibe dein Anliegen oder deinen Vorschlag." };
  }

  try {
    await ensureMeldungTable();

    let newMeldung: MeldungItem;

    if ((db as any)?.meldung?.create) {
      newMeldung = await (db as any).meldung.create({
        data: {
          titel: trimmedTitel,
          kategorie,
          nachricht: trimmedNachricht,
          bereich,
          absenderName: trimmedAbsender,
          prioritaet,
          status: "OFFEN",
        },
      });
    } else {
      const pool = getDbPool();
      const insertSql = `
        INSERT INTO "Meldung"
          ("titel", "kategorie", "nachricht", "bereich", "absenderName", "prioritaet", "status", "createdAt", "updatedAt")
        VALUES
          ($1, $2, $3, $4, $5, $6, 'OFFEN', NOW(), NOW())
        RETURNING *;
      `;
      const res = await pool.query(insertSql, [
        trimmedTitel,
        kategorie,
        trimmedNachricht,
        bereich,
        trimmedAbsender,
        prioritaet,
      ]);
      newMeldung = mapRowToMeldung(res.rows[0]);
    }

    // Kategorie-Klartext für ActivityLog
    const katName =
      kategorie === "IDEE"
        ? "Idee / Vorschlag"
        : kategorie === "PROBLEM"
        ? "Problem / Fehler"
        : kategorie === "BESCHWERDE"
        ? "Beschwerde / Anmerkung"
        : "Sonstiges";

    await logActivity({
      bereich: bereich === "OFFICE" ? "OFFICE" : "TECHNIKER",
      aktion: "MELDUNG_GESENDET",
      beschreibung: `${katName} eingereicht von ${trimmedAbsender}: "${trimmedTitel}"`,
      details: trimmedNachricht.length > 120 ? `${trimmedNachricht.slice(0, 120)}...` : trimmedNachricht,
    });

    await sendAdminMeldungEmailOnce(newMeldung);

    revalidatePath("/admin");
    revalidatePath("/office");
    revalidatePath("/monteur");
    revalidatePath("/techniker");
    revalidatePath("/");

    return { success: true, meldung: newMeldung };
  } catch (error: any) {
    console.error("Fehler beim Erstellen der Meldung:", error);
    return { success: false, error: error.message || "Fehler beim Speichern der Meldung in der Datenbank." };
  }
}

export interface CreateQuickErrorReportInput {
  punkt: string;
  nachricht: string;
  bereich: "MONTEUR" | "OFFICE" | "ADMIN" | string;
  absenderName?: string;
  prioritaet?: "NORMAL" | "WICHTIG" | "DRINGEND" | string;
  kontextDetails?: string;
}

/**
 * Schnelle Fehlermeldung von jedem beliebigen Punkt der App direkt an den Admin + Eintrag im ActivityLog
 */
export async function createQuickErrorReport(
  input: CreateQuickErrorReportInput
): Promise<{ success: boolean; error?: string; meldung?: MeldungItem }> {
  const auth = await requireAuth(["TECHNIKER", "MONTEUR", "OFFICE", "ADMIN"]);
  if (!auth.ok) {
    return { success: false, error: auth.error };
  }

  const punkt = input.punkt?.trim() || "Allgemein";
  const nachricht = input.nachricht?.trim();
  const kontext = input.kontextDetails?.trim();
  const prioritaet = input.prioritaet?.trim() || "WICHTIG";
  const bereich = input.bereich?.trim() || "MONTEUR";

  if (!nachricht) {
    return { success: false, error: "Bitte gib eine kurze Nachricht zum Fehler ein." };
  }

  let absender = input.absenderName?.trim() || "";
  try {
    const currentUser = await getCurrentUser();
    if (currentUser) {
      absender = currentUser.name || currentUser.username;
    }
  } catch {}
  if (!absender) {
    absender = bereich === "OFFICE" ? "Office" : bereich === "ADMIN" ? "Admin" : "Monteur";
  }

  const titel = `Fehler: ${punkt}`;
  const fullNachricht = kontext
    ? `${nachricht}\n\n--- Automatischer Kontext ---\nBereich: ${bereich}\nStelle: ${punkt}\n${kontext}`
    : `${nachricht}\n\n(Gemeldet bei: ${punkt})`;

  try {
    await ensureMeldungTable();

    let newMeldung: MeldungItem;
    if ((db as any)?.meldung?.create) {
      newMeldung = await (db as any).meldung.create({
        data: {
          titel,
          kategorie: "PROBLEM",
          nachricht: fullNachricht,
          bereich,
          absenderName: absender,
          prioritaet,
          status: "OFFEN",
        },
      });
    } else {
      const pool = getDbPool();
      const res = await pool.query(
        `INSERT INTO "Meldung"
          ("titel", "kategorie", "nachricht", "bereich", "absenderName", "prioritaet", "status", "createdAt", "updatedAt")
         VALUES ($1, 'PROBLEM', $2, $3, $4, $5, 'OFFEN', NOW(), NOW())
         RETURNING *;`,
        [titel, fullNachricht, bereich, absender, prioritaet]
      );
      newMeldung = mapRowToMeldung(res.rows[0]);
    }

    // Immer verbindlich im ActivityLog protokollieren
    await logActivity({
      bereich: bereich === "OFFICE" ? "OFFICE" : bereich === "ADMIN" ? "ADMIN" : "TECHNIKER",
      aktion: "FEHLERMELDUNG",
      beschreibung: `Fehlermeldung bei "${punkt}" von ${absender}: ${
        nachricht.length > 140 ? `${nachricht.slice(0, 140)}...` : nachricht
      }`,
      details: kontext ? `Nachricht: ${nachricht} | Kontext: ${kontext}` : `Nachricht: ${nachricht}`,
    });

    await sendAdminMeldungEmailOnce(newMeldung);

    revalidatePath("/admin");
    revalidatePath("/office");
    revalidatePath("/monteur");
    revalidatePath("/techniker");
    revalidatePath("/");

    return { success: true, meldung: newMeldung };
  } catch (error: any) {
    console.error("Fehler beim Senden der Fehlermeldung:", error);
    return { success: false, error: error.message || "Fehlermeldung konnte nicht gesendet werden." };
  }
}

/**
 * Status oder Antwort einer Meldung durch den Admin aktualisieren
 */
export async function updateMeldungStatus(
  id: number,
  input: UpdateMeldungInput
): Promise<{ success: boolean; error?: string; meldung?: MeldungItem }> {
  const auth = await requireAuth(["ADMIN"]);
  if (!auth.ok) {
    return { success: false, error: auth.error };
  }

  try {
    await ensureMeldungTable();

    const pool = getDbPool();
    const existingRes = await pool.query('SELECT * FROM "Meldung" WHERE id = $1', [id]);
    if (!existingRes.rows[0]) {
      return { success: false, error: "Meldung nicht gefunden." };
    }

    const current = mapRowToMeldung(existingRes.rows[0]);
    const nextStatus = input.status !== undefined ? input.status : current.status;
    const nextAntwort = input.antwort !== undefined ? input.antwort : current.antwort;

    let updated: MeldungItem;

    if ((db as any)?.meldung?.update) {
      updated = await (db as any).meldung.update({
        where: { id },
        data: {
          status: nextStatus,
          antwort: nextAntwort,
        },
      });
    } else {
      const updateSql = `
        UPDATE "Meldung"
        SET "status" = $1, "antwort" = $2, "updatedAt" = NOW()
        WHERE id = $3
        RETURNING *;
      `;
      const res = await pool.query(updateSql, [nextStatus, nextAntwort, id]);
      updated = mapRowToMeldung(res.rows[0]);
    }

    await logActivity({
      bereich: "ADMIN",
      aktion: "MELDUNG_STATUS_UPDATE",
      beschreibung: `Meldung #${id} ("${updated.titel}") auf Status "${nextStatus}" gesetzt.`,
      details: nextAntwort ? `Admin-Notiz: ${nextAntwort}` : undefined,
    });

    revalidatePath("/admin");
    revalidatePath("/office");
    revalidatePath("/monteur");
    revalidatePath("/techniker");

    return { success: true, meldung: updated };
  } catch (error: any) {
    console.error("Fehler beim Aktualisieren der Meldung:", error);
    return { success: false, error: error.message || "Fehler beim Aktualisieren." };
  }
}

/**
 * Meldung löschen (nur Admin)
 */
export async function deleteMeldung(id: number): Promise<{ success: boolean; error?: string }> {
  const auth = await requireAuth(["ADMIN"]);
  if (!auth.ok) {
    return { success: false, error: auth.error };
  }

  try {
    await ensureMeldungTable();

    const pool = getDbPool();
    const existingRes = await pool.query('SELECT * FROM "Meldung" WHERE id = $1', [id]);
    const titel = existingRes.rows[0]?.titel || `#${id}`;

    await pool.query('DELETE FROM "Meldung" WHERE id = $1', [id]);

    await logActivity({
      bereich: "ADMIN",
      aktion: "MELDUNG_DELETE",
      beschreibung: `Meldung #${id} ("${titel}") gelöscht.`,
    });

    revalidatePath("/admin");
    return { success: true };
  } catch (error: any) {
    console.error("Fehler beim Löschen der Meldung:", error);
    return { success: false, error: error.message || "Fehler beim Löschen der Meldung." };
  }
}

/**
 * Aktuellen Status & Einstellungen für Admin-E-Mail-Benachrichtigungen laden (nur Admin)
 */
export async function getAdminMailConfig(): Promise<AdminMailSettingsPublic | null> {
  const auth = await requireAuth(["ADMIN"]);
  if (!auth.ok) return null;
  return getAdminMailSettingsPublic();
}

/**
 * SMTP-Einstellungen für Admin-Benachrichtigungen speichern (nur Admin, sofort aktiv ohne .env-Edit)
 */
export async function updateAdminMailConfig(
  input: SaveAdminMailSettingsInput
): Promise<{ success: boolean; config?: AdminMailSettingsPublic; error?: string }> {
  const auth = await requireAuth(["ADMIN"]);
  if (!auth.ok) {
    return { success: false, error: auth.error };
  }

  try {
    const config = await saveAdminMailSettings(input);
    await logActivity({
      bereich: "ADMIN",
      aktion: "MAIL_CONFIG_UPDATE",
      beschreibung: `Admin-E-Mail-Benachrichtigung konfiguriert (Empfänger: ${config.to}, Host: ${config.host}:${config.port}).`,
    });
    revalidatePath("/admin");
    return { success: true, config };
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : "Konnte E-Mail-Einstellungen nicht speichern.";
    return { success: false, error: msg };
  }
}

/**
 * Sendet eine sofortige Test-E-Mail an die hinterlegte Admin-Adresse (nur Admin)
 */
export async function testAdminMailConfig(): Promise<{
  success: boolean;
  message: string;
  config?: AdminMailSettingsPublic;
}> {
  const auth = await requireAuth(["ADMIN"]);
  if (!auth.ok) {
    return { success: false, message: auth.error || "Keine Berechtigung." };
  }

  const result = await sendAdminTestEmail();
  const config = await getAdminMailSettingsPublic();
  return { ...result, config };
}

