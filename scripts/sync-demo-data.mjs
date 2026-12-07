#!/usr/bin/env node
import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { Pool } from "pg";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const APP_DIR = path.resolve(__dirname, "..");

const rawUrl = (process.env.DATABASE_URL || "").replace(/\[|\]/g, "");
const pool = new Pool({
  connectionString: rawUrl,
  ssl:
    rawUrl.includes("supabase.co") || rawUrl.includes("pooler.supabase.com")
      ? { rejectUnauthorized: false }
      : undefined,
});

async function main() {
  const matsRes = await pool.query('SELECT * FROM "Material" ORDER BY "id" ASC');
  const varsRes = await pool.query(
    'SELECT v.*, g.name AS "groesseName" FROM "MaterialVariante" v LEFT JOIN "Groesse" g ON g.id = v."groesseId" ORDER BY v."id" ASC'
  );
  const grsRes = await pool.query('SELECT * FROM "Groesse" ORDER BY "id" ASC');
  const autosRes = await pool.query('SELECT * FROM "Auto" ORDER BY "id" ASC');
  let links = [];
  try {
    const linksRes = await pool.query('SELECT * FROM "WebLink" ORDER BY "id" ASC');
    links = linksRes.rows;
  } catch {}

  const materialsWithVariants = matsRes.rows.map((m) => {
    const varianten = varsRes.rows
      .filter((v) => v.materialId === m.id)
      .map((v) => ({
        id: v.id,
        artikelnummer: v.artikelnummer,
        mindestbestand: v.mindestbestand ?? 5,
        istBestand: v.istBestand ?? 0,
        isBestellt: Boolean(v.isBestellt),
        bestelltAm: v.bestelltAm ? new Date(v.bestelltAm).toISOString() : null,
        bestelltMenge: v.bestelltMenge ?? 0,
        bestelltNotiz: v.bestelltNotiz ?? null,
        url: v.url ?? null,
        materialId: m.id,
        groesseId: v.groesseId,
        groesse: {
          id: v.groesseId,
          name: v.groesseName || "Standard",
        },
        createdAt: v.createdAt ? new Date(v.createdAt).toISOString() : new Date().toISOString(),
        updatedAt: v.updatedAt ? new Date(v.updatedAt).toISOString() : new Date().toISOString(),
      }));

    return {
      id: m.id,
      name: m.name,
      hersteller: m.hersteller ?? null,
      beschreibung: m.beschreibung ?? null,
      lagerort: m.lagerort ?? null,
      kategorie: m.kategorie ?? "STANDARD",
      einheit: m.einheit ?? "Stk.",
      createdAt: m.createdAt ? new Date(m.createdAt).toISOString() : new Date().toISOString(),
      updatedAt: m.updatedAt ? new Date(m.updatedAt).toISOString() : new Date().toISOString(),
      varianten,
    };
  });

  const groessenList = grsRes.rows.map((g) => ({
    id: g.id,
    name: g.name,
    createdAt: g.createdAt ? new Date(g.createdAt).toISOString() : new Date().toISOString(),
    updatedAt: g.updatedAt ? new Date(g.updatedAt).toISOString() : new Date().toISOString(),
    _count: {
      varianten: varsRes.rows.filter((v) => v.groesseId === g.id).length,
    },
  }));

  const autosList = autosRes.rows.map((a) => ({
    id: a.id,
    name: a.name,
    kennzeichen: a.kennzeichen ?? null,
    modell: a.modell ?? null,
    defekte: a.defekte ?? null,
    tuevTermin: a.tuevTermin ? new Date(a.tuevTermin).toISOString() : null,
    anmerkungen: a.anmerkungen ?? null,
    kilometerstand: a.kilometerstand ?? null,
    status: a.status || "BEREIT",
    createdAt: a.createdAt ? new Date(a.createdAt).toISOString() : new Date().toISOString(),
    updatedAt: a.updatedAt ? new Date(a.updatedAt).toISOString() : new Date().toISOString(),
  }));

  const linksList = links.map((l) => ({
    id: l.id,
    titel: l.titel,
    url: l.url,
    beschreibung: l.beschreibung ?? null,
    kategorie: l.kategorie || "Allgemein",
    icon: l.icon ?? null,
    createdAt: l.createdAt ? new Date(l.createdAt).toISOString() : new Date().toISOString(),
    updatedAt: l.updatedAt ? new Date(l.updatedAt).toISOString() : new Date().toISOString(),
  }));

  const fallbackTs = `// Automatisch generierte Fallback-Daten für den Lagerliste Demo-Modus (Stand: ${new Date().toISOString()})
import { MaterialWithVarianten } from "@/actions/materialien";
import { GroesseWithCount } from "@/actions/groessen";
import { AutoItem } from "@/actions/autos";
import { WebLinkItem } from "@/actions/links";

export const DEMO_FALLBACK_MATERIALIEN: MaterialWithVarianten[] = ${JSON.stringify(materialsWithVariants, null, 2)} as any;

export const DEMO_FALLBACK_GROESSEN: GroesseWithCount[] = ${JSON.stringify(groessenList, null, 2)} as any;

export const DEMO_FALLBACK_AUTOS: AutoItem[] = ${JSON.stringify(autosList, null, 2)} as any;

export const DEMO_FALLBACK_LINKS: WebLinkItem[] = ${JSON.stringify(linksList, null, 2)} as any;
`;

  const fallbackPath = path.join(APP_DIR, "src", "lib", "demoFallbackData.ts");
  fs.writeFileSync(fallbackPath, fallbackTs, "utf8");

  const dumpDir = "C:/Users/benja/Downloads/Demo Apk Lager";
  if (fs.existsSync(dumpDir)) {
    fs.writeFileSync(
      path.join(dumpDir, "db_dump.json"),
      JSON.stringify(
        {
          materials: matsRes.rows,
          varianten: varsRes.rows,
          groessen: grsRes.rows,
          autos: autosRes.rows,
          links,
        },
        null,
        2
      ),
      "utf8"
    );
  }

  console.log("Demo-Daten erfolgreich synchronisiert:", {
    materialien: materialsWithVariants.length,
    varianten: varsRes.rows.length,
    groessen: groessenList.length,
    autos: autosList.length,
    links: linksList.length,
  });

  await pool.end();
}

main().catch((err) => {
  console.error("Fehler beim Demo-Daten-Sync:", err);
  process.exit(1);
});
