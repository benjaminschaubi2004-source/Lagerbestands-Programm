"use server";

import { db, getDbPool } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { logActivity } from "@/actions/logs";
import { requireAuth } from "@/lib/auth";

export interface MaterialVarianteInfo {
  id: number;
  artikelnummer: string;
  mindestbestand: number;
  istBestand: number;
  isBestellt?: boolean;
  bestelltAm?: Date | null;
  bestelltMenge?: number | null;
  bestelltNotiz?: string | null;
  url?: string | null;
  materialId: number;
  groesseId: number;
  groesse: {
    id: number;
    name: string;
  };
  createdAt: Date;
  updatedAt: Date;
}

export interface MaterialWithVarianten {
  id: number;
  name: string;
  hersteller: string | null;
  beschreibung: string | null;
  lagerort?: string | null;
  kategorie?: string | null;
  einheit?: string | null;
  createdAt: Date;
  updatedAt: Date;
  varianten: MaterialVarianteInfo[];
}

export interface CreateVarianteInput {
  groesseId?: number;
  newGroesseName?: string;
  artikelnummer: string;
  mindestbestand: number;
  istBestand?: number;
  url?: string | null;
}

/**
 * Stellt sicher, dass die Spalten "lagerort", "kategorie", "einheit" und "url" in PostgreSQL existieren
 */
async function ensureMaterialColumns(): Promise<void> {
  const pool = getDbPool();
  await pool.query(`
    ALTER TABLE "Material" ADD COLUMN IF NOT EXISTS "lagerort" TEXT;
    ALTER TABLE "Material" ADD COLUMN IF NOT EXISTS "kategorie" TEXT DEFAULT 'STANDARD';
    ALTER TABLE "Material" ADD COLUMN IF NOT EXISTS "einheit" TEXT DEFAULT 'Stk.';
    ALTER TABLE "MaterialVariante" ADD COLUMN IF NOT EXISTS "url" TEXT;
  `);
}

export async function getMaterialien(search?: string): Promise<MaterialWithVarianten[]> {
  const auth = await requireAuth(["TECHNIKER", "MONTEUR", "OFFICE", "ADMIN"]);
  if (!auth.ok) return [];

  try {
    await ensureMaterialColumns();
  } catch {}

  try {
    const where: any = {};

    if (search && search.trim() !== "") {
      const term = search.trim();
      where.OR = [
        { name: { contains: term, mode: "insensitive" } },
        { hersteller: { contains: term, mode: "insensitive" } },
        { beschreibung: { contains: term, mode: "insensitive" } },
        { lagerort: { contains: term, mode: "insensitive" } },
        {
          varianten: {
            some: {
              artikelnummer: { contains: term, mode: "insensitive" },
            },
          },
        },
      ];
    }

    const items = await db.material.findMany({
      where,
      orderBy: { name: "asc" },
      include: {
        varianten: {
          include: {
            groesse: {
              select: { id: true, name: true },
            },
          },
          orderBy: {
            groesse: { name: "asc" },
          },
        },
      },
    });

    return items;
  } catch (error) {
    console.warn("Hinweis: Datenbank noch nicht erreichbar oder unkonfiguriert (Materialien).");
    return [];
  }
}

export interface CreateMaterialInput {
  name: string;
  hersteller?: string | null;
  beschreibung?: string | null;
  lagerort?: string | null;
  kategorie?: string | null;
  einheit?: string | null;
  varianten?: CreateVarianteInput[];
}

export async function createMaterial(data: CreateMaterialInput): Promise<{
  success: boolean;
  error?: string;
  material?: MaterialWithVarianten;
}> {
  const auth = await requireAuth(["TECHNIKER", "MONTEUR", "ADMIN"]);
  if (!auth.ok) return { success: false, error: auth.error };

  const name = data.name?.trim();
  const hersteller = data.hersteller?.trim() || null;
  const beschreibung = data.beschreibung?.trim() || null;
  const lagerort = data.lagerort?.trim() || null;
  const kategorie = data.kategorie?.trim() || "STANDARD";
  const einheit = kategorie === "SCHRAUBEN_KLEINKRAM" ? "Pakete" : (data.einheit?.trim() || "Stk.");

  if (!name) {
    return { success: false, error: "Der Materialname ist ein Pflichtfeld." };
  }

  try {
    await ensureMaterialColumns();
    const existing = await db.material.findUnique({
      where: { name },
    });
    if (existing) {
      return { success: false, error: `Ein Material mit dem Namen "${name}" existiert bereits.` };
    }

    // Validiere Varianten falls vorhanden
    const validVariantsToCreate: Array<{
      groesseId: number;
      artikelnummer: string;
      mindestbestand: number;
      istBestand: number;
      url?: string | null;
    }> = [];

    if (data.varianten && data.varianten.length > 0) {
      for (const v of data.varianten) {
        const artNr = v.artikelnummer?.trim();
        if (!artNr) continue;

        // Prüfe ob Artikelnummer doppelt
        const existingArt = await db.materialVariante.findUnique({
          where: { artikelnummer: artNr },
        });
        if (existingArt) {
          return { success: false, error: `Artikelnummer "${artNr}" ist bereits vergeben.` };
        }

        let targetGId = v.groesseId ? Number(v.groesseId) : null;
        if (v.newGroesseName && v.newGroesseName.trim()) {
          const gName = v.newGroesseName.trim();
          let g = await db.groesse.findUnique({ where: { name: gName } });
          if (!g) {
            g = await db.groesse.create({ data: { name: gName } });
          }
          targetGId = g.id;
        }

        if (targetGId) {
          validVariantsToCreate.push({
            groesseId: targetGId,
            artikelnummer: artNr,
            mindestbestand: Math.max(0, Number(v.mindestbestand) || 0),
            istBestand: Math.max(0, Number(v.istBestand) || 0),
            url: v.url?.trim() || null,
          });
        }
      }
    }

    const created = await db.material.create({
      data: {
        name,
        hersteller,
        beschreibung,
        lagerort,
        kategorie,
        einheit,
        ...(validVariantsToCreate.length > 0
          ? {
              varianten: {
                create: validVariantsToCreate,
              },
            }
          : {}),
      },
      include: {
        varianten: {
          include: {
            groesse: { select: { id: true, name: true } },
          },
        },
      },
    });

    await logActivity({
      bereich: "ADMIN",
      aktion: "MATERIAL_CREATE",
      beschreibung: `Neues Material "${name}"${hersteller ? ` (Hersteller: ${hersteller})` : ""}${lagerort ? ` [Lager: ${lagerort}]` : ""} angelegt.`,
      details: validVariantsToCreate.length > 0 ? `${validVariantsToCreate.length} initiale Größen-Variante(n) erstellt.` : undefined,
    });

    revalidatePath("/");
    revalidatePath("/monteur");
    revalidatePath("/techniker");
    revalidatePath("/office");
    revalidatePath("/admin");
    return { success: true, material: created };
  } catch (error) {
    console.error("Fehler beim Anlegen des Materials:", error);
    return { success: false, error: "Material konnte nicht angelegt werden." };
  }
}

export async function updateMaterial(
  id: number,
  data: {
    name: string;
    hersteller?: string | null;
    beschreibung?: string | null;
    lagerort?: string | null;
    kategorie?: string | null;
    einheit?: string | null;
  }
): Promise<{ success: boolean; error?: string }> {
  const auth = await requireAuth(["ADMIN"]);
  if (!auth.ok) return { success: false, error: auth.error };

  const name = data.name?.trim();
  const hersteller = data.hersteller !== undefined ? (data.hersteller?.trim() || null) : undefined;
  const beschreibung = data.beschreibung !== undefined ? (data.beschreibung?.trim() || null) : undefined;
  const lagerort = data.lagerort !== undefined ? (data.lagerort?.trim() || null) : undefined;
  const kategorie = data.kategorie !== undefined ? (data.kategorie?.trim() || "STANDARD") : undefined;
  const einheit =
    kategorie !== undefined
      ? kategorie === "SCHRAUBEN_KLEINKRAM"
        ? "Pakete"
        : data.einheit?.trim() || "Stk."
      : data.einheit !== undefined
      ? data.einheit?.trim() || "Stk."
      : undefined;

  if (!name) {
    return { success: false, error: "Der Materialname ist ein Pflichtfeld." };
  }

  try {
    await ensureMaterialColumns();

    const duplicate = await db.material.findFirst({
      where: {
        name,
        id: { not: id },
      },
    });
    if (duplicate) {
      return { success: false, error: `Ein Material mit dem Namen "${name}" existiert bereits.` };
    }

    await db.material.update({
      where: { id },
      data: {
        name,
        ...(hersteller !== undefined ? { hersteller } : {}),
        ...(beschreibung !== undefined ? { beschreibung } : {}),
        ...(lagerort !== undefined ? { lagerort } : {}),
        ...(kategorie !== undefined ? { kategorie } : {}),
        ...(einheit !== undefined ? { einheit } : {}),
      },
    });

    await logActivity({
      bereich: "ADMIN",
      aktion: "MATERIAL_UPDATE",
      beschreibung: `Material ID #${id} aktualisiert ("${name}"${hersteller ? `, Hersteller: "${hersteller}"` : ""}${lagerort ? `, Lager: "${lagerort}"` : ""}${kategorie ? `, Tag: "${kategorie}"` : ""}).`,
    });

    revalidatePath("/");
    revalidatePath("/monteur");
    revalidatePath("/techniker");
    revalidatePath("/office");
    revalidatePath("/admin");
    return { success: true };
  } catch (error) {
    console.error("Fehler beim Aktualisieren des Materials:", error);
    return { success: false, error: "Material konnte nicht aktualisiert werden." };
  }
}

/**
 * Tag / Zähleinheit schnell umschalten ("STANDARD" <-> "SCHRAUBEN_KLEINKRAM")
 */
export async function setMaterialKategorie(
  id: number,
  kategorie: "STANDARD" | "SCHRAUBEN_KLEINKRAM"
): Promise<{ success: boolean; error?: string }> {
  const auth = await requireAuth(["ADMIN"]);
  if (!auth.ok) return { success: false, error: auth.error };

  try {
    await ensureMaterialColumns();
    const einheit = kategorie === "SCHRAUBEN_KLEINKRAM" ? "Pakete" : "Stk.";

    try {
      await db.material.update({
        where: { id },
        data: { kategorie, einheit },
      });
    } catch {
      const pool = getDbPool();
      await pool.query('UPDATE "Material" SET "kategorie" = $1, "einheit" = $2, "updatedAt" = NOW() WHERE id = $3', [
        kategorie,
        einheit,
        id,
      ]);
    }

    await logActivity({
      bereich: "ADMIN",
      aktion: "MATERIAL_TAG_UPDATE",
      beschreibung: `Material ID #${id} Tag geändert auf "${kategorie === "SCHRAUBEN_KLEINKRAM" ? "Schrauben/Kleinkram (Pakete)" : "Standard (Stück)"}".`,
    });

    revalidatePath("/");
    revalidatePath("/monteur");
    revalidatePath("/techniker");
    revalidatePath("/office");
    revalidatePath("/admin");
    return { success: true };
  } catch (err: any) {
    console.error("Fehler beim Setzen des Tags:", err);
    return { success: false, error: err.message || "Fehler beim Setzen des Tags." };
  }
}

export async function deleteMaterial(id: number): Promise<{ success: boolean; error?: string }> {
  const auth = await requireAuth(["ADMIN"]);
  if (!auth.ok) return { success: false, error: auth.error };

  try {
    const toDelete = await db.material.findUnique({ where: { id } });
    await db.material.delete({
      where: { id },
    });

    await logActivity({
      bereich: "ADMIN",
      aktion: "MATERIAL_DELETE",
      beschreibung: `Material "${toDelete?.name || id}" samt zugehöriger Varianten gelöscht.`,
      details: `Material-ID #${id}`,
    });

    revalidatePath("/");
    revalidatePath("/monteur");
    revalidatePath("/techniker");
    revalidatePath("/office");
    revalidatePath("/admin");
    return { success: true };
  } catch (error) {
    console.error("Fehler beim Löschen des Materials:", error);
    return { success: false, error: "Material konnte nicht gelöscht werden." };
  }
}

/* ---------------- VARIANTEN CRUD ---------------- */

export async function addVariante(
  materialId: number,
  data: CreateVarianteInput
): Promise<{ success: boolean; error?: string }> {
  const auth = await requireAuth(["TECHNIKER", "MONTEUR", "ADMIN"]);
  if (!auth.ok) return { success: false, error: auth.error };

  const artikelnummer = data.artikelnummer?.trim();
  const mindestbestand = Math.max(0, Number(data.mindestbestand) || 0);
  const istBestand = Math.max(0, Number(data.istBestand) || 0);

  if (!artikelnummer) {
    return { success: false, error: "Artikelnummer ist ein Pflichtfeld." };
  }

  try {
    // Falls eine neue Größe direkt eingetippt wurde
    let groesseId = data.groesseId ? Number(data.groesseId) : null;
    if (data.newGroesseName && data.newGroesseName.trim()) {
      const gName = data.newGroesseName.trim();
      let g = await db.groesse.findUnique({ where: { name: gName } });
      if (!g) {
        g = await db.groesse.create({ data: { name: gName } });
      }
      groesseId = g.id;
    }

    if (!groesseId) {
      return { success: false, error: "Bitte wähle eine Größe aus oder gib eine neue Größe an." };
    }

    // Prüfe eindeutige Artikelnummer
    const existingArtNr = await db.materialVariante.findUnique({
      where: { artikelnummer },
    });
    if (existingArtNr) {
      return { success: false, error: `Artikelnummer "${artikelnummer}" wird bereits verwendet.` };
    }

    // Prüfe, ob Material diese Größe schon hat
    const existingPair = await db.materialVariante.findUnique({
      where: {
        materialId_groesseId: {
          materialId,
          groesseId,
        },
      },
    });
    if (existingPair) {
      return {
        success: false,
        error: "Für dieses Material existiert bereits eine Variante mit dieser Größe.",
      };
    }

    const createdVar = await db.materialVariante.create({
      data: {
        materialId,
        groesseId,
        artikelnummer,
        mindestbestand,
        istBestand,
        url: data.url?.trim() || null,
      },
      include: {
        material: true,
        groesse: true,
      },
    });

    await logActivity({
      bereich: "ADMIN",
      aktion: "VARIANTE_CREATE",
      beschreibung: `Größen-Variante "${artikelnummer}" (${createdVar.groesse.name}) für Material "${createdVar.material.name}" angelegt.`,
      details: `Mindestbestand: ${mindestbestand} Stk. | Ist-Bestand: ${istBestand} Stk.${data.url ? ` | URL hinterlegt` : ""}`,
    });

    revalidatePath("/");
    revalidatePath("/monteur");
    revalidatePath("/techniker");
    revalidatePath("/office");
    revalidatePath("/admin");
    return { success: true };
  } catch (error) {
    console.error("Fehler beim Hinzufügen der Variante:", error);
    return { success: false, error: "Variante konnte nicht angelegt werden." };
  }
}

export async function updateVariante(
  id: number,
  data: {
    artikelnummer: string;
    mindestbestand: number;
    istBestand?: number;
    url?: string | null;
  }
): Promise<{ success: boolean; error?: string }> {
  const auth = await requireAuth(["ADMIN"]);
  if (!auth.ok) return { success: false, error: auth.error };

  const artikelnummer = data.artikelnummer?.trim();
  const mindestbestand = Math.max(0, Number(data.mindestbestand) || 0);
  const istBestand = data.istBestand !== undefined ? Math.max(0, Number(data.istBestand) || 0) : undefined;
  const url = data.url !== undefined ? (data.url?.trim() || null) : undefined;

  if (!artikelnummer) {
    return { success: false, error: "Artikelnummer darf nicht leer sein." };
  }

  try {
    const existingArtNr = await db.materialVariante.findFirst({
      where: {
        artikelnummer,
        id: { not: id },
      },
    });
    if (existingArtNr) {
      return { success: false, error: `Artikelnummer "${artikelnummer}" wird bereits verwendet.` };
    }

    const updatedVar = await db.materialVariante.update({
      where: { id },
      data: {
        artikelnummer,
        mindestbestand,
        ...(istBestand !== undefined ? { istBestand } : {}),
        ...(url !== undefined ? { url } : {}),
      },
      include: {
        material: true,
        groesse: true,
      },
    });

    await logActivity({
      bereich: "ADMIN",
      aktion: "VARIANTE_UPDATE",
      beschreibung: `Größen-Variante "${artikelnummer}" (${updatedVar.groesse.name}) für "${updatedVar.material.name}" aktualisiert.`,
      details: `Mindestbestand: ${mindestbestand} Stk.${istBestand !== undefined ? ` | Ist-Bestand: ${istBestand} Stk.` : ""}`,
    });

    revalidatePath("/");
    revalidatePath("/monteur");
    revalidatePath("/techniker");
    revalidatePath("/office");
    revalidatePath("/admin");
    return { success: true };
  } catch (error) {
    console.error("Fehler beim Aktualisieren der Variante:", error);
    return { success: false, error: "Variante konnte nicht aktualisiert werden." };
  }
}

/**
 * URL (Shop-Link / Lieferantenlink) für eine bestimmte Größen-Variante hinterlegen oder entfernen
 */
export async function updateVarianteUrl(
  varianteId: number,
  url: string | null
): Promise<{ success: boolean; error?: string; url?: string | null }> {
  const auth = await requireAuth(["OFFICE", "ADMIN"]);
  if (!auth.ok) return { success: false, error: auth.error };

  try {
    await ensureMaterialColumns();
    const id = Number(varianteId);
    if (!id || isNaN(id)) {
      return { success: false, error: "Ungültige Varianten-ID." };
    }

    let cleanedUrl = url && url.trim() !== "" ? url.trim() : null;
    if (cleanedUrl && !/^https?:\/\//i.test(cleanedUrl)) {
      cleanedUrl = "https://" + cleanedUrl;
    }

    let updatedVar: any = null;
    try {
      updatedVar = await db.materialVariante.update({
        where: { id },
        data: { url: cleanedUrl },
        include: {
          material: true,
          groesse: true,
        },
      });
    } catch {
      const pool = getDbPool();
      const res = await pool.query(
        `UPDATE "MaterialVariante" SET "url" = $1, "updatedAt" = NOW() WHERE id = $2 RETURNING *`,
        [cleanedUrl, id]
      );
      if (res.rows.length === 0) {
        return { success: false, error: "Variante nicht gefunden." };
      }
      const mRes = await pool.query(
        `SELECT m.name as "materialName", g.name as "groesseName" 
         FROM "MaterialVariante" mv 
         LEFT JOIN "Material" m ON m.id = mv."materialId" 
         LEFT JOIN "Groesse" g ON g.id = mv."groesseId" 
         WHERE mv.id = $1`,
        [id]
      );
      const mRow = mRes.rows[0];
      updatedVar = {
        ...res.rows[0],
        material: { name: mRow?.materialName || `Material #${res.rows[0].materialId}` },
        groesse: { name: mRow?.groesseName || "" },
      };
    }

    await logActivity({
      bereich: "OFFICE",
      aktion: "VARIANTE_URL_UPDATE",
      beschreibung: cleanedUrl
        ? `Shop-URL für "${updatedVar.material.name} (${updatedVar.groesse.name})" hinterlegt.`
        : `Shop-URL für "${updatedVar.material.name} (${updatedVar.groesse.name})" entfernt.`,
      details: cleanedUrl ? `Link: ${cleanedUrl}` : undefined,
    });

    revalidatePath("/");
    revalidatePath("/office");
    revalidatePath("/admin");
    return { success: true, url: cleanedUrl };
  } catch (err: any) {
    console.error("Fehler beim Aktualisieren der URL:", err);
    return { success: false, error: err.message || "Fehler beim Aktualisieren der URL." };
  }
}

export async function deleteVariante(id: number): Promise<{ success: boolean; error?: string }> {
  const auth = await requireAuth(["ADMIN"]);
  if (!auth.ok) return { success: false, error: auth.error };

  try {
    const toDeleteVar = await db.materialVariante.findUnique({
      where: { id },
      include: { material: true, groesse: true },
    });
    await db.materialVariante.delete({
      where: { id },
    });

    await logActivity({
      bereich: "ADMIN",
      aktion: "VARIANTE_DELETE",
      beschreibung: `Größen-Variante "${toDeleteVar?.artikelnummer || id}" (${toDeleteVar?.groesse.name}) für Material "${toDeleteVar?.material.name}" gelöscht.`,
      details: `Variante-ID #${id}`,
    });

    revalidatePath("/");
    revalidatePath("/monteur");
    revalidatePath("/techniker");
    revalidatePath("/office");
    revalidatePath("/admin");
    return { success: true };
  } catch (error) {
    console.error("Fehler beim Löschen der Variante:", error);
    return { success: false, error: "Variante konnte nicht gelöscht werden." };
  }
}

/* ---------------- TECHNIKER-SUCHE & BESTANDS-PRÜFUNG ---------------- */

export interface TechnikerLookupResult {
  found: boolean;
  variante?: {
    id: number;
    artikelnummer: string;
    mindestbestand: number;
    istBestand: number;
    groesseName: string;
    materialName: string;
    beschreibung: string | null;
    isBelowMinStock: boolean;
  };
  error?: string;
}

export async function getVarianteByMaterialAndGroesse(
  materialId: number,
  groesseId: number
): Promise<TechnikerLookupResult> {
  const auth = await requireAuth(["TECHNIKER", "MONTEUR", "OFFICE", "ADMIN"]);
  if (!auth.ok) return { found: false, error: auth.error };

  try {
    const variante = await db.materialVariante.findUnique({
      where: {
        materialId_groesseId: {
          materialId,
          groesseId,
        },
      },
      include: {
        groesse: true,
        material: true,
      },
    });

    if (!variante) {
      return {
        found: false,
        error: "Für die gewählte Kombination aus Material und Größe ist keine Artikelnummer hinterlegt.",
      };
    }

    return {
      found: true,
      variante: {
        id: variante.id,
        artikelnummer: variante.artikelnummer,
        mindestbestand: variante.mindestbestand,
        istBestand: variante.istBestand,
        groesseName: variante.groesse.name,
        materialName: variante.material.name,
        beschreibung: variante.material.beschreibung,
        isBelowMinStock: variante.istBestand < variante.mindestbestand,
      },
    };
  } catch (error) {
    console.error("Fehler bei Techniker-Abfrage:", error);
    return { found: false, error: "Fehler beim Abrufen der Stammdaten." };
  }
}

export interface BuchungInfo {
  id: number;
  typ: string;
  menge: number;
  bestandVorher: number;
  bestandNachher: number;
  createdAt: Date;
  variante: {
    id: number;
    artikelnummer: string;
    groesse: {
      name: string;
    };
    material: {
      id: number;
      name: string;
    };
  };
}

export async function getBuchungen(limit = 25): Promise<BuchungInfo[]> {
  const auth = await requireAuth(["TECHNIKER", "MONTEUR", "OFFICE", "ADMIN"]);
  if (!auth.ok) return [];

  try {
    const list = await db.buchung.findMany({
      take: limit,
      orderBy: { createdAt: "desc" },
      include: {
        variante: {
          select: {
            id: true,
            artikelnummer: true,
            groesse: {
              select: { name: true },
            },
            material: {
              select: { id: true, name: true },
            },
          },
        },
      },
    });
    return list;
  } catch (error) {
    console.warn("Hinweis: Fehler beim Laden der Buchungen:", error);
    return [];
  }
}

export async function bookBestand(
  varianteId: number,
  menge: number,
  typ: "ausgabe" | "einnahme"
): Promise<{ success: boolean; error?: string; neuerBestand?: number }> {
  const auth = await requireAuth(["TECHNIKER", "MONTEUR", "ADMIN"]);
  if (!auth.ok) return { success: false, error: auth.error };

  if (menge <= 0) {
    return { success: false, error: "Die Menge muss mindestens 1 sein." };
  }

  try {
    const variante = await db.materialVariante.findUnique({
      where: { id: varianteId },
      include: {
        material: true,
        groesse: true,
      },
    });
    if (!variante) {
      return { success: false, error: "Variante nicht gefunden." };
    }

    const bestandVorher = variante.istBestand;
    let bestandNachher = bestandVorher;

    if (typ === "ausgabe") {
      if (variante.istBestand < menge) {
        return {
          success: false,
          error: `Nicht genügend Bestand vorhanden! Aktuell auf Lager: ${variante.istBestand} Stk., gewünschte Entnahme: ${menge} Stk.`,
        };
      }
      bestandNachher = bestandVorher - menge;

      await db.$transaction([
        db.materialVariante.update({
          where: { id: varianteId },
          data: { istBestand: bestandNachher },
        }),
        db.buchung.create({
          data: {
            typ: "AUSGANG",
            menge,
            bestandVorher,
            bestandNachher,
            varianteId,
          },
        }),
      ]);
    } else {
      // Einnahme / Einlagern
      bestandNachher = bestandVorher + menge;

      const isRestocked = bestandNachher >= variante.mindestbestand;
      const updateData: any = { istBestand: bestandNachher };
      // Wenn der Mindestbestand wieder erreicht oder überschritten ist, wird der Status "bestellt" automatisch zurückgesetzt
      if (isRestocked && (variante as any).isBestellt) {
        updateData.isBestellt = false;
        updateData.bestelltAm = null;
        updateData.bestelltMenge = null;
        updateData.bestelltNotiz = null;
      }

      await db.$transaction([
        db.materialVariante.update({
          where: { id: varianteId },
          data: updateData,
        }),
        db.buchung.create({
          data: {
            typ: "EINGANG",
            menge,
            bestandVorher,
            bestandNachher,
            varianteId,
          },
        }),
      ]);
    }

    await logActivity({
      bereich: "TECHNIKER",
      aktion: typ === "ausgabe" ? "AUSGABE" : "EINNAHME",
      beschreibung:
        typ === "ausgabe"
          ? `Ausgabe: ${menge} Stk. ${variante.material.name} (${variante.groesse.name}) entnommen.`
          : `Einnahme: ${menge} Stk. ${variante.material.name} (${variante.groesse.name}) eingelagert.`,
      details: `Art.-Nr: ${variante.artikelnummer} | Bestand: ${bestandVorher} Stk. ➔ ${bestandNachher} Stk.`,
    });

    revalidatePath("/");
    revalidatePath("/techniker");
    revalidatePath("/monteur");
    revalidatePath("/office");
    revalidatePath("/admin");
    return { success: true, neuerBestand: bestandNachher };
  } catch (error) {
    console.error("Fehler beim Buchen des Bestands:", error);
    return { success: false, error: "Buchung konnte nicht durchgeführt werden." };
  }
}

export async function bookEntnahme(
  varianteId: number,
  menge: number
): Promise<{ success: boolean; error?: string; neuerBestand?: number }> {
  return bookBestand(varianteId, menge, "ausgabe");
}

/* ---------------- OFFICE: MATERIAL-BESTELLSTATUS ---------------- */

export interface OrderMaterialInput {
  bestelltMenge?: number | null;
  bestelltNotiz?: string | null;
}

export interface OrderResult {
  success: boolean;
  error?: string;
  variante?: {
    id: number;
    isBestellt: boolean;
    bestelltAm?: Date | null;
    bestelltMenge?: number | null;
    bestelltNotiz?: string | null;
  };
}

/**
 * Setzt den Status einer Material-Variante auf 'isBestellt = true'.
 * Dadurch gilt sie im Office nicht mehr als kritisch oder ausverkauft.
 */
export async function orderMaterialVariante(
  varianteId: number,
  options?: OrderMaterialInput
): Promise<OrderResult> {
  const auth = await requireAuth(["OFFICE", "ADMIN"]);
  if (!auth.ok) return { success: false, error: auth.error };

  try {
    const id = Number(varianteId);
    if (!id || isNaN(id)) {
      return { success: false, error: "Ungültige Varianten-ID." };
    }

    const menge =
      options?.bestelltMenge !== undefined && options?.bestelltMenge !== null
        ? Math.max(1, Math.round(Number(options.bestelltMenge)))
        : null;
    const notiz = options?.bestelltNotiz?.trim() || null;
    const now = new Date();

    let updatedVariante: any = null;

    try {
      updatedVariante = await db.materialVariante.update({
        where: { id },
        data: {
          isBestellt: true,
          bestelltAm: now,
          bestelltMenge: menge,
          bestelltNotiz: notiz,
        },
        include: {
          material: true,
          groesse: true,
        },
      });
    } catch (prismaErr) {
      // Direkter PostgreSQL Fallback
      const pool = getDbPool();
      const res = await pool.query(
        `UPDATE "MaterialVariante" 
         SET "isBestellt" = true, "bestelltAm" = $1, "bestelltMenge" = $2, "bestelltNotiz" = $3, "updatedAt" = NOW() 
         WHERE id = $4 
         RETURNING *`,
        [now, menge, notiz, id]
      );
      if (res.rows.length === 0) {
        return { success: false, error: "Variante nicht gefunden." };
      }
      const mRes = await pool.query(
        `SELECT m.name as "materialName", g.name as "groesseName" 
         FROM "MaterialVariante" mv 
         LEFT JOIN "Material" m ON m.id = mv."materialId" 
         LEFT JOIN "Groesse" g ON g.id = mv."groesseId" 
         WHERE mv.id = $1`,
        [id]
      );
      const mRow = mRes.rows[0];
      updatedVariante = {
        ...res.rows[0],
        material: { name: mRow?.materialName || `Material #${res.rows[0].materialId}` },
        groesse: { name: mRow?.groesseName || "" },
      };
    }

    await logActivity({
      bereich: "OFFICE",
      aktion: "MATERIAL_BESTELLT",
      beschreibung: `Material "${updatedVariante.material.name}" (${updatedVariante.groesse.name}) als bestellt markiert.${menge ? ` Bestellmenge: ${menge} Stk.` : ""}`,
      details: `Art.-Nr: ${updatedVariante.artikelnummer}${notiz ? ` | Notiz: ${notiz}` : ""}`,
    });

    revalidatePath("/");
    revalidatePath("/office");
    revalidatePath("/admin");
    revalidatePath("/monteur");
    revalidatePath("/techniker");

    return {
      success: true,
      variante: {
        id: Number(updatedVariante.id),
        isBestellt: true,
        bestelltAm: now,
        bestelltMenge: menge,
        bestelltNotiz: notiz,
      },
    };
  } catch (error) {
    console.error("Fehler beim Bestellen der Variante:", error);
    return { success: false, error: "Bestellstatus konnte nicht gesetzt werden." };
  }
}

/**
 * Hebt den 'isBestellt'-Status auf (Stornierung oder manuelle Rücksetzung).
 */
export async function cancelOrderMaterialVariante(
  varianteId: number
): Promise<OrderResult> {
  const auth = await requireAuth(["OFFICE", "ADMIN"]);
  if (!auth.ok) return { success: false, error: auth.error };

  try {
    const id = Number(varianteId);
    if (!id || isNaN(id)) {
      return { success: false, error: "Ungültige Varianten-ID." };
    }

    let updatedVariante: any = null;

    try {
      updatedVariante = await db.materialVariante.update({
        where: { id },
        data: {
          isBestellt: false,
          bestelltAm: null,
          bestelltMenge: null,
          bestelltNotiz: null,
        },
        include: {
          material: true,
          groesse: true,
        },
      });
    } catch (prismaErr) {
      const pool = getDbPool();
      const res = await pool.query(
        `UPDATE "MaterialVariante" 
         SET "isBestellt" = false, "bestelltAm" = NULL, "bestelltMenge" = NULL, "bestelltNotiz" = NULL, "updatedAt" = NOW() 
         WHERE id = $1 
         RETURNING *`,
        [id]
      );
      if (res.rows.length === 0) {
        return { success: false, error: "Variante nicht gefunden." };
      }
      const mRes = await pool.query(
        `SELECT m.name as "materialName", g.name as "groesseName" 
         FROM "MaterialVariante" mv 
         LEFT JOIN "Material" m ON m.id = mv."materialId" 
         LEFT JOIN "Groesse" g ON g.id = mv."groesseId" 
         WHERE mv.id = $1`,
        [id]
      );
      const mRow = mRes.rows[0];
      updatedVariante = {
        ...res.rows[0],
        material: { name: mRow?.materialName || `Material #${res.rows[0].materialId}` },
        groesse: { name: mRow?.groesseName || "" },
      };
    }

    await logActivity({
      bereich: "OFFICE",
      aktion: "BESTELLUNG_STORNO",
      beschreibung: `Bestell-Status für "${updatedVariante.material.name}" (${updatedVariante.groesse.name}) aufgehoben.`,
      details: `Art.-Nr: ${updatedVariante.artikelnummer}`,
    });

    revalidatePath("/");
    revalidatePath("/office");
    revalidatePath("/admin");
    revalidatePath("/monteur");
    revalidatePath("/techniker");

    return {
      success: true,
      variante: {
        id: Number(updatedVariante.id),
        isBestellt: false,
        bestelltAm: null,
        bestelltMenge: null,
        bestelltNotiz: null,
      },
    };
  } catch (error) {
    console.error("Fehler beim Zurücksetzen des Bestellstatus:", error);
    return { success: false, error: "Bestellstatus konnte nicht aufgehoben werden." };
  }
}
