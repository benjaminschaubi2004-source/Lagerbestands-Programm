"use server";

import { db, getDbPool } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { requireAuth } from "@/lib/auth";

export interface MonteurNotizItem {
  id: number;
  titel: string;
  inhalt: string;
  kommission: string | null;
  baustelle: string | null;
  materialName: string | null;
  fotoUrl: string | null;
  monteurName: string;
  bereich: "MONTEUR" | "OFFICE" | string;
  anOfficeGesendet: boolean;
  gesendetAm: Date | null;
  officeGeloescht: boolean;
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
  fotoUrl?: string | null;
  monteurName?: string | null;
  bereich?: "MONTEUR" | "OFFICE" | string;
  anOfficeGesendet?: boolean;
  prioritaet?: "NORMAL" | "WICHTIG" | "DRINGEND" | string;
  farbcode?: "YELLOW" | "BLUE" | "GREEN" | "ROSE" | "PURPLE" | string;
}

export interface UpdateMonteurNotizInput {
  titel?: string;
  inhalt?: string;
  kommission?: string | null;
  baustelle?: string | null;
  materialName?: string | null;
  fotoUrl?: string | null;
  prioritaet?: "NORMAL" | "WICHTIG" | "DRINGEND" | string;
  farbcode?: "YELLOW" | "BLUE" | "GREEN" | "ROSE" | "PURPLE" | string;
  anOfficeGesendet?: boolean;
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
    fotoUrl: row.fotoUrl ?? null,
    monteurName: row.monteurName || "Monteur",
    bereich: row.bereich || "MONTEUR",
    anOfficeGesendet: Boolean(row.anOfficeGesendet),
    gesendetAm: row.gesendetAm ? new Date(row.gesendetAm) : null,
    officeGeloescht: Boolean(row.officeGeloescht),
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
async function ensureMonteurNotizTable(): Promise<void> {
  const pool = getDbPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS "MonteurNotiz" (
      "id" SERIAL PRIMARY KEY,
      "titel" TEXT NOT NULL,
      "inhalt" TEXT NOT NULL,
      "kommission" TEXT,
      "baustelle" TEXT,
      "materialName" TEXT,
      "fotoUrl" TEXT,
      "monteurName" TEXT NOT NULL DEFAULT 'Monteur',
      "bereich" TEXT NOT NULL DEFAULT 'MONTEUR',
      "anOfficeGesendet" BOOLEAN NOT NULL DEFAULT false,
      "gesendetAm" TIMESTAMP(3),
      "officeGeloescht" BOOLEAN NOT NULL DEFAULT false,
      "erledigt" BOOLEAN NOT NULL DEFAULT false,
      "prioritaet" TEXT NOT NULL DEFAULT 'NORMAL',
      "farbcode" TEXT DEFAULT 'YELLOW',
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // Spalten ergänzen, falls Tabelle bereits aus Vorversion existierte
  await pool.query(`
    ALTER TABLE "MonteurNotiz" ADD COLUMN IF NOT EXISTS "kommission" TEXT;
    ALTER TABLE "MonteurNotiz" ADD COLUMN IF NOT EXISTS "baustelle" TEXT;
    ALTER TABLE "MonteurNotiz" ADD COLUMN IF NOT EXISTS "materialName" TEXT;
    ALTER TABLE "MonteurNotiz" ADD COLUMN IF NOT EXISTS "fotoUrl" TEXT;
    ALTER TABLE "MonteurNotiz" ADD COLUMN IF NOT EXISTS "bereich" TEXT NOT NULL DEFAULT 'MONTEUR';
    ALTER TABLE "MonteurNotiz" ADD COLUMN IF NOT EXISTS "anOfficeGesendet" BOOLEAN NOT NULL DEFAULT false;
    ALTER TABLE "MonteurNotiz" ADD COLUMN IF NOT EXISTS "gesendetAm" TIMESTAMP(3);
    ALTER TABLE "MonteurNotiz" ADD COLUMN IF NOT EXISTS "officeGeloescht" BOOLEAN NOT NULL DEFAULT false;
    ALTER TABLE "MonteurNotiz" ADD COLUMN IF NOT EXISTS "prioritaet" TEXT NOT NULL DEFAULT 'NORMAL';
    ALTER TABLE "MonteurNotiz" ADD COLUMN IF NOT EXISTS "farbcode" TEXT DEFAULT 'YELLOW';
    ALTER TABLE "MonteurNotiz" ADD COLUMN IF NOT EXISTS "erledigt" BOOLEAN NOT NULL DEFAULT false;
  `);

  // Alte Notizen bereinigen, bei denen zuvor der Platzhalter "(Foto)" als Inhalt gespeichert wurde
  try {
    await pool.query(`
      UPDATE "MonteurNotiz"
      SET "inhalt" = ''
      WHERE "inhalt" = '(Foto)' AND "fotoUrl" IS NOT NULL;
    `);
  } catch {}

  // Sicherstellen, dass alte Notizen nicht im ActivityLog auftauchen (Datenschutz / Privatsphäre)
  try {
    await pool.query(`
      DELETE FROM "ActivityLog" 
      WHERE "aktion" LIKE 'NOTIZ_%';
    `);
  } catch {
    // Falls ActivityLog noch nicht existiert, ignorieren
  }
}

/**
 * Holt alle Notizen für den angegebenen Bereich:
 * - MONTEUR: Private Notizen des Monteurs (inkl. an Office gesendete)
 * - OFFICE: Office-eigene Notizen + alle Notizen, die von Monteuren an das Office übermittelt wurden,
 *           solange sie vom Office noch nicht gelöscht wurden.
 */
export async function getMonteurNotizen(
  bereich: "MONTEUR" | "OFFICE" | string = "MONTEUR"
): Promise<MonteurNotizItem[]> {
  const auth = await requireAuth(
    bereich === "OFFICE" ? ["OFFICE", "ADMIN"] : ["TECHNIKER", "MONTEUR", "ADMIN"]
  );
  if (!auth.ok) return [];

  try {
    await ensureMonteurNotizTable();

    const pool = getDbPool();
    let query = 'SELECT * FROM "MonteurNotiz"';
    const params: any[] = [];

    if (bereich === "MONTEUR") {
      query += ' WHERE "bereich" = \'MONTEUR\' OR "bereich" IS NULL';
    } else if (bereich === "OFFICE") {
      query += ' WHERE ("bereich" = \'OFFICE\' OR "anOfficeGesendet" = true) AND ("officeGeloescht" = false OR "officeGeloescht" IS NULL)';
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
  const auth = await requireAuth(["TECHNIKER", "MONTEUR", "OFFICE", "ADMIN"]);
  if (!auth.ok) return { success: false, error: auth.error };

  const trimmedInhalt = input.inhalt !== undefined ? input.inhalt.trim() : "";
  const fotoUrl = input.fotoUrl?.trim() || null;

  if (!trimmedInhalt && !fotoUrl) {
    return { success: false, error: "Bitte Notiztext oder ein Foto eingeben." };
  }

  const trimmedTitel = input.titel?.trim() || (trimmedInhalt ? trimmedInhalt.slice(0, 40) : "Foto-Notiz");
  const kommission = input.kommission?.trim() || null;
  const baustelle = input.baustelle?.trim() || null;
  const materialName = input.materialName?.trim() || null;
  const monteurName = input.monteurName?.trim() || "Monteur";
  const bereich = input.bereich?.trim() || "MONTEUR";
  const anOfficeGesendet = Boolean(input.anOfficeGesendet);
  const gesendetAm = anOfficeGesendet ? new Date() : null;
  const prioritaet = input.prioritaet?.trim() || "NORMAL";
  const farbcode = input.farbcode?.trim() || "YELLOW";

  try {
    await ensureMonteurNotizTable();
    let created: MonteurNotizItem | null = null;

    if ((db as any)?.monteurNotiz?.create) {
      try {
        created = await (db as any).monteurNotiz.create({
          data: {
            titel: trimmedTitel,
            inhalt: trimmedInhalt,
            kommission,
            baustelle,
            materialName,
            fotoUrl,
            monteurName,
            bereich,
            anOfficeGesendet,
            gesendetAm,
            officeGeloescht: false,
            erledigt: false,
            prioritaet,
            farbcode,
          },
        });
      } catch (prismaCreateErr) {
        console.warn("Prisma create fehlgeschlagen (nutze SQL-Fallback):", prismaCreateErr);
        created = null;
      }
    }

    if (!created) {
      const pool = getDbPool();
      const res = await pool.query(
        `INSERT INTO "MonteurNotiz" 
         ("titel", "inhalt", "kommission", "baustelle", "materialName", "fotoUrl", "monteurName", "bereich", "anOfficeGesendet", "gesendetAm", "officeGeloescht", "erledigt", "prioritaet", "farbcode", "createdAt", "updatedAt")
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, false, false, $11, $12, NOW(), NOW())
         RETURNING *`,
        [trimmedTitel, trimmedInhalt, kommission, baustelle, materialName, fotoUrl, monteurName, bereich, anOfficeGesendet, gesendetAm, prioritaet, farbcode]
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
 * Notiz an das Office senden / übermitteln
 */
export async function sendNotizToOffice(
  id: number
): Promise<{ success: boolean; notiz?: MonteurNotizItem; error?: string }> {
  const auth = await requireAuth(["TECHNIKER", "MONTEUR", "ADMIN"]);
  if (!auth.ok) return { success: false, error: auth.error };

  try {
    await ensureMonteurNotizTable();

    const now = new Date();
    let updated: MonteurNotizItem | null = null;

    if ((db as any)?.monteurNotiz?.update) {
      try {
        updated = await (db as any).monteurNotiz.update({
          where: { id },
          data: {
            anOfficeGesendet: true,
            gesendetAm: now,
            officeGeloescht: false,
          },
        });
      } catch (prismaUpdateErr) {
        console.warn("Prisma sendNotizToOffice update fehlgeschlagen (nutze SQL-Fallback):", prismaUpdateErr);
        updated = null;
      }
    }

    if (!updated) {
      const pool = getDbPool();
      const res = await pool.query(
        `UPDATE "MonteurNotiz"
         SET "anOfficeGesendet" = true, "gesendetAm" = NOW(), "officeGeloescht" = false, "updatedAt" = NOW()
         WHERE "id" = $1
         RETURNING *`,
        [id]
      );
      if (!res.rows[0]) return { success: false, error: "Notiz nicht gefunden." };
      updated = mapRowToNotiz(res.rows[0]);
    }

    revalidatePath("/monteur");
    revalidatePath("/techniker");
    revalidatePath("/office");
    revalidatePath("/admin");
    revalidatePath("/");

    return { success: true, notiz: updated };
  } catch (err: any) {
    console.error("Fehler beim Senden der Notiz an das Office:", err);
    return { success: false, error: err.message || "Fehler beim Senden an das Office." };
  }
}

/**
 * Bestehende Notiz aktualisieren (KEIN Audit-Log)
 */
export async function updateMonteurNotiz(
  id: number,
  input: UpdateMonteurNotizInput
): Promise<{ success: boolean; notiz?: MonteurNotizItem; error?: string }> {
  const auth = await requireAuth(["TECHNIKER", "MONTEUR", "OFFICE", "ADMIN"]);
  if (!auth.ok) return { success: false, error: auth.error };

  try {
    await ensureMonteurNotizTable();

    let existing: MonteurNotizItem | null = null;
    if ((db as any)?.monteurNotiz?.findUnique) {
      try {
        existing = await (db as any).monteurNotiz.findUnique({ where: { id } });
      } catch {
        existing = null;
      }
    }
    if (!existing) {
      const pool = getDbPool();
      const res = await pool.query('SELECT * FROM "MonteurNotiz" WHERE "id" = $1', [id]);
      if (res.rows[0]) existing = mapRowToNotiz(res.rows[0]);
    }

    if (!existing) {
      return { success: false, error: "Notiz nicht gefunden." };
    }

    const titel = input.titel !== undefined ? (input.titel.trim() || "Notiz") : existing.titel;
    const inhalt = input.inhalt !== undefined ? input.inhalt.trim() : existing.inhalt;
    const fotoUrl = input.fotoUrl !== undefined ? (input.fotoUrl?.trim() || null) : existing.fotoUrl;
    if (!inhalt && !fotoUrl) {
      return { success: false, error: "Bitte Notiztext oder ein Foto eingeben." };
    }

    const kommission = input.kommission !== undefined ? (input.kommission?.trim() || null) : existing.kommission;
    const baustelle = input.baustelle !== undefined ? (input.baustelle?.trim() || null) : existing.baustelle;
    const materialName = input.materialName !== undefined ? (input.materialName?.trim() || null) : existing.materialName;
    const prioritaet = input.prioritaet !== undefined ? (input.prioritaet?.trim() || "NORMAL") : existing.prioritaet;
    const farbcode = input.farbcode !== undefined ? (input.farbcode?.trim() || "YELLOW") : existing.farbcode;
    const erledigt = input.erledigt !== undefined ? Boolean(input.erledigt) : existing.erledigt;

    let anOfficeGesendet = existing.anOfficeGesendet;
    let gesendetAm = existing.gesendetAm;
    let officeGeloescht = existing.officeGeloescht;

    if (input.anOfficeGesendet !== undefined) {
      anOfficeGesendet = Boolean(input.anOfficeGesendet);
      if (anOfficeGesendet) {
        if (!existing.anOfficeGesendet) {
          gesendetAm = new Date();
        }
        // Sobald Notiz erneut gesendet/geändert wird, wieder im Office anzeigen
        officeGeloescht = false;
      }
    }

    let updated: MonteurNotizItem | null = null;

    if ((db as any)?.monteurNotiz?.update) {
      try {
        updated = await (db as any).monteurNotiz.update({
          where: { id },
          data: {
            titel,
            inhalt,
            kommission,
            baustelle,
            materialName,
            fotoUrl,
            prioritaet,
            farbcode,
            anOfficeGesendet,
            gesendetAm,
            officeGeloescht,
            erledigt,
          },
        });
      } catch (prismaUpdateErr) {
        console.warn("Prisma updateMonteurNotiz update fehlgeschlagen (nutze SQL-Fallback):", prismaUpdateErr);
        updated = null;
      }
    }

    if (!updated) {
      const pool = getDbPool();
      const res = await pool.query(
        `UPDATE "MonteurNotiz"
         SET "titel" = $1, "inhalt" = $2, "kommission" = $3, "baustelle" = $4, "materialName" = $5, "fotoUrl" = $6,
             "prioritaet" = $7, "farbcode" = $8, "anOfficeGesendet" = $9, "gesendetAm" = $10, "officeGeloescht" = $11, "erledigt" = $12, "updatedAt" = NOW()
         WHERE "id" = $13
         RETURNING *`,
        [titel, inhalt, kommission, baustelle, materialName, fotoUrl, prioritaet, farbcode, anOfficeGesendet, gesendetAm, officeGeloescht, erledigt, id]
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
  const auth = await requireAuth(["TECHNIKER", "MONTEUR", "OFFICE", "ADMIN"]);
  if (!auth.ok) return { success: false, error: auth.error };

  try {
    await ensureMonteurNotizTable();

    let newStatus = false;
    let handled = false;

    if ((db as any)?.monteurNotiz?.findUnique && (db as any)?.monteurNotiz?.update) {
      try {
        const existing = await (db as any).monteurNotiz.findUnique({ where: { id } });
        if (existing) {
          newStatus = !existing.erledigt;
          await (db as any).monteurNotiz.update({
            where: { id },
            data: { erledigt: newStatus },
          });
          handled = true;
        }
      } catch {
        handled = false;
      }
    }

    if (!handled) {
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
 * Notiz löschen / ausblenden:
 * - Wenn das Office die Notiz löscht: verschwindet sie NUR im Office (officeGeloescht = true),
 *   bleibt aber beim Monteur vollständig erhalten.
 * - Wenn der Monteur seine Notiz löscht: wird sie komplett gelöscht.
 */
export async function deleteMonteurNotiz(
  id: number,
  bereich: "MONTEUR" | "OFFICE" | string = "MONTEUR"
): Promise<{ success: boolean; error?: string }> {
  const auth = await requireAuth(
    bereich === "OFFICE" ? ["OFFICE", "ADMIN"] : ["TECHNIKER", "MONTEUR", "ADMIN"]
  );
  if (!auth.ok) return { success: false, error: auth.error };

  try {
    await ensureMonteurNotizTable();

    if (bereich === "OFFICE") {
      // Nur im Office ausblenden / entfernen -> Monteur behält seine Notiz!
      let handled = false;
      if ((db as any)?.monteurNotiz?.update) {
        try {
          await (db as any).monteurNotiz.update({
            where: { id },
            data: { officeGeloescht: true },
          });
          handled = true;
        } catch {
          handled = false;
        }
      }

      if (!handled) {
        const pool = getDbPool();
        await pool.query(
          'UPDATE "MonteurNotiz" SET "officeGeloescht" = true, "updatedAt" = NOW() WHERE "id" = $1',
          [id]
        );
      }
    } else {
      // Monteur löscht seine Notiz vollständig
      let handled = false;
      if ((db as any)?.monteurNotiz?.delete) {
        try {
          await (db as any).monteurNotiz.delete({ where: { id } });
          handled = true;
        } catch {
          handled = false;
        }
      }

      if (!handled) {
        const pool = getDbPool();
        await pool.query('DELETE FROM "MonteurNotiz" WHERE "id" = $1', [id]);
      }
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
