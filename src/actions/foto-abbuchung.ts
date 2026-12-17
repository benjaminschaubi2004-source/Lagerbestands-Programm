"use server";

import { db } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { requireAuth } from "@/lib/auth";
import { logActivity } from "@/actions/logs";
import fs from "node:fs/promises";
import path from "node:path";

export type FotoScanProvider = "gemini" | "ollama";
export type FotoScanProviderSetting = "auto" | FotoScanProvider;

export interface FotoScanConfigStatus {
  configured: boolean;
  activeProvider: FotoScanProvider | null;
  availableProviders: FotoScanProvider[];
  providerSetting: FotoScanProviderSetting;
  hasGeminiApiKey: boolean;
  geminiKeyMasked: string | null;
  geminiKeySource: "admin" | "env" | null;
  geminiModel: string;
  ollamaModel: string;
  ollamaBaseUrl: string;
  configSource: "admin" | "env";
  updatedAt: string | null;
  updatedBy: string | null;
}

export interface SaveFotoScanConfigInput {
  providerSetting: FotoScanProviderSetting;
  geminiApiKey?: string;
  clearGeminiApiKey?: boolean;
  geminiModel?: string;
  ollamaBaseUrl?: string;
  ollamaModel?: string;
}

export interface SaveFotoScanConfigResult {
  success: boolean;
  error?: string;
  config?: FotoScanConfigStatus;
}

export interface TestFotoScanConnectionResult {
  success: boolean;
  message: string;
  installedModels?: string[];
}

interface PersistedFotoScanConfig {
  providerSetting: FotoScanProviderSetting;
  geminiApiKey?: string;
  geminiModel?: string;
  ollamaBaseUrl?: string;
  ollamaModel?: string;
  updatedAt?: string;
  updatedBy?: string;
}

const CONFIG_FILE_PATH = path.join(process.cwd(), ".foto-scan-config.json");
const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
const RETIRED_GEMINI_MODELS = new Set(["gemini-2.5-flash", "gemini-2.0-flash", "gemini-1.5-flash"]);

function normalizeGeminiModel(model?: string | null): string {
  const trimmed = (model || "").trim();
  if (!trimmed || RETIRED_GEMINI_MODELS.has(trimmed)) {
    return DEFAULT_GEMINI_MODEL;
  }
  return trimmed;
}

function maskApiKey(key: string | null): string | null {
  if (!key) return null;
  const trimmed = key.trim();
  if (trimmed.length <= 8) return "••••••••";
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

async function readPersistedConfig(): Promise<PersistedFotoScanConfig | null> {
  try {
    const raw = await fs.readFile(CONFIG_FILE_PATH, "utf-8");
    const parsed = JSON.parse(raw) as Partial<PersistedFotoScanConfig>;
    const setting = parsed?.providerSetting;
    if (setting !== "auto" && setting !== "gemini" && setting !== "ollama") {
      return null;
    }
    return {
      providerSetting: setting,
      geminiApiKey:
        typeof parsed.geminiApiKey === "string" && parsed.geminiApiKey.trim()
          ? parsed.geminiApiKey.trim()
          : undefined,
      geminiModel:
        typeof parsed.geminiModel === "string" && parsed.geminiModel.trim()
          ? normalizeGeminiModel(parsed.geminiModel)
          : undefined,
      ollamaBaseUrl: typeof parsed.ollamaBaseUrl === "string" ? parsed.ollamaBaseUrl.trim() : undefined,
      ollamaModel: typeof parsed.ollamaModel === "string" ? parsed.ollamaModel.trim() : undefined,
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : undefined,
      updatedBy: typeof parsed.updatedBy === "string" ? parsed.updatedBy : undefined,
    };
  } catch {
    return null;
  }
}

async function getEffectiveGeminiApiKey(): Promise<{ key: string | null; source: "admin" | "env" | null }> {
  const persisted = await readPersistedConfig();
  if (persisted?.geminiApiKey) {
    return { key: persisted.geminiApiKey, source: "admin" };
  }
  const envKey = process.env.GEMINI_API_KEY?.trim();
  if (envKey) {
    return { key: envKey, source: "env" };
  }
  return { key: null, source: null };
}

export interface RecognizedMaterialItem {
  tempId: string;
  erkanntText: string;
  menge: number;
  varianteId: number | null;
  sicherheit: "hoch" | "mittel" | "niedrig";
  hinweis: string | null;
}

export interface AnalyzeFotoResult {
  success: boolean;
  error?: string;
  providerUsed?: FotoScanProvider;
  modelUsed?: string;
  items?: RecognizedMaterialItem[];
}

export interface BatchAusgabeItemInput {
  varianteId: number;
  menge: number;
}

export interface BatchAusgabeResult {
  success: boolean;
  error?: string;
  bookedCount?: number;
  totalUnits?: number;
  summary?: Array<{
    varianteId: number;
    materialName: string;
    groesseName: string;
    artikelnummer: string;
    menge: number;
    bestandVorher: number;
    bestandNachher: number;
    einheit: string;
  }>;
}

interface CatalogEntry {
  varianteId: number;
  materialName: string;
  groesseName: string;
  artikelnummer: string;
  hersteller: string | null;
  lagerort: string | null;
  kategorie: string | null;
  einheit: string;
  istBestand: number;
}

async function getResolvedScanConfig(): Promise<FotoScanConfigStatus> {
  const persisted = await readPersistedConfig();

  const rawEnvSetting = (process.env.FOTO_SCAN_PROVIDER || "auto").trim().toLowerCase();
  const envSetting: FotoScanProviderSetting =
    rawEnvSetting === "gemini" || rawEnvSetting === "ollama" ? rawEnvSetting : "auto";

  const providerSetting: FotoScanProviderSetting = persisted?.providerSetting ?? envSetting;
  const adminKey = persisted?.geminiApiKey || null;
  const envKey = process.env.GEMINI_API_KEY?.trim() || null;
  const effectiveKey = adminKey || envKey;
  const hasGeminiApiKey = Boolean(effectiveKey);
  const geminiKeySource: "admin" | "env" | null = adminKey ? "admin" : envKey ? "env" : null;

  const geminiModel = normalizeGeminiModel(persisted?.geminiModel || process.env.GEMINI_MODEL);
  const ollamaModel =
    persisted?.ollamaModel || process.env.OLLAMA_MODEL?.trim() || "qwen2.5vl:3b";
  const ollamaBaseUrl = (
    persisted?.ollamaBaseUrl ||
    process.env.OLLAMA_BASE_URL?.trim() ||
    "http://127.0.0.1:11434"
  ).replace(/\/+$/, "");

  const hasOllamaExplicit =
    providerSetting === "ollama" ||
    Boolean(persisted?.ollamaBaseUrl) ||
    Boolean(persisted?.ollamaModel) ||
    Boolean(process.env.OLLAMA_BASE_URL?.trim()) ||
    Boolean(process.env.OLLAMA_MODEL?.trim());

  const availableProviders: FotoScanProvider[] = [];
  if (hasGeminiApiKey) availableProviders.push("gemini");
  if (hasOllamaExplicit) availableProviders.push("ollama");

  let activeProvider: FotoScanProvider | null = null;
  if (providerSetting === "gemini") {
    activeProvider = hasGeminiApiKey ? "gemini" : null;
  } else if (providerSetting === "ollama") {
    activeProvider = "ollama";
  } else if (hasGeminiApiKey) {
    activeProvider = "gemini";
  } else if (hasOllamaExplicit) {
    activeProvider = "ollama";
  }

  return {
    configured: activeProvider !== null,
    activeProvider,
    availableProviders,
    providerSetting,
    hasGeminiApiKey,
    geminiKeyMasked: maskApiKey(effectiveKey),
    geminiKeySource,
    geminiModel,
    ollamaModel,
    ollamaBaseUrl,
    configSource: persisted ? "admin" : "env",
    updatedAt: persisted?.updatedAt ?? null,
    updatedBy: persisted?.updatedBy ?? null,
  };
}

/**
 * Liefert den aktuellen Konfigurationsstatus der Foto-Erkennung (ohne Klartext-API-Keys preiszugeben).
 */
export async function getFotoScanConfigStatus(): Promise<FotoScanConfigStatus> {
  const auth = await requireAuth(["TECHNIKER", "MONTEUR", "OFFICE", "ADMIN"]);
  if (!auth.ok) {
    return {
      configured: false,
      activeProvider: null,
      availableProviders: [],
      providerSetting: "auto",
      hasGeminiApiKey: false,
      geminiKeyMasked: null,
      geminiKeySource: null,
      geminiModel: DEFAULT_GEMINI_MODEL,
      ollamaModel: "qwen2.5vl:3b",
      ollamaBaseUrl: "http://127.0.0.1:11434",
      configSource: "env",
      updatedAt: null,
      updatedBy: null,
    };
  }
  return getResolvedScanConfig();
}

/**
 * Speichert die Foto-Scan-Auswahl inkl. optionalem Gemini API-Key dauerhaft auf dem Server (.foto-scan-config.json, Rechte 0600).
 * Greift sofort für Monteur, Office & Admin – ohne .env-Bearbeitung und ohne Server-Neustart.
 */
export async function saveFotoScanAdminConfig(
  input: SaveFotoScanConfigInput
): Promise<SaveFotoScanConfigResult> {
  const auth = await requireAuth(["ADMIN"]);
  if (!auth.ok) {
    return { success: false, error: auth.error };
  }

  const providerSetting = input?.providerSetting;
  if (providerSetting !== "auto" && providerSetting !== "gemini" && providerSetting !== "ollama") {
    return { success: false, error: "Ungültiger Provider-Wert. Erlaubt sind Gemini, Ollama oder Automatisch." };
  }

  const geminiModel = normalizeGeminiModel(input.geminiModel);
  const ollamaModel = (input.ollamaModel ?? "").trim() || "qwen2.5vl:3b";
  const ollamaBaseUrlRaw = (input.ollamaBaseUrl ?? "").trim() || "http://127.0.0.1:11434";

  if (!/^[a-zA-Z0-9._:/-]+$/.test(geminiModel) || geminiModel.length > 80) {
    return { success: false, error: "Ungültiger Gemini-Modellname." };
  }
  if (!/^[a-zA-Z0-9._:/-]+$/.test(ollamaModel) || ollamaModel.length > 80) {
    return { success: false, error: "Ungültiger Ollama-Modellname." };
  }

  let normalizedOllamaUrl: string;
  try {
    const parsedUrl = new URL(ollamaBaseUrlRaw);
    if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
      return { success: false, error: "Die Ollama-URL muss mit http:// oder https:// beginnen." };
    }
    normalizedOllamaUrl = parsedUrl.toString().replace(/\/+$/, "");
  } catch {
    return { success: false, error: "Ungültige Ollama-URL (z.B. http://127.0.0.1:11434)." };
  }

  const existing = await readPersistedConfig();
  const incomingKey = (input.geminiApiKey ?? "").trim();
  let nextGeminiApiKey: string | undefined = existing?.geminiApiKey;
  let keyChangeNote = "API-Key unverändert";

  if (input.clearGeminiApiKey) {
    nextGeminiApiKey = undefined;
    keyChangeNote = "Admin-API-Key entfernt";
  } else if (incomingKey) {
    if (incomingKey.length < 10 || incomingKey.length > 256 || /\s/.test(incomingKey)) {
      return { success: false, error: "Der eingegebene Gemini API-Key hat ein ungültiges Format." };
    }
    nextGeminiApiKey = incomingKey;
    keyChangeNote = "Gemini API-Key gespeichert";
  }

  const payload: PersistedFotoScanConfig = {
    providerSetting,
    ...(nextGeminiApiKey ? { geminiApiKey: nextGeminiApiKey } : {}),
    geminiModel,
    ollamaBaseUrl: normalizedOllamaUrl,
    ollamaModel,
    updatedAt: new Date().toISOString(),
    updatedBy: auth.user.name || auth.user.username,
  };

  try {
    await fs.writeFile(CONFIG_FILE_PATH, JSON.stringify(payload, null, 2) + "\n", {
      encoding: "utf-8",
      mode: 0o600,
    });
    await fs.chmod(CONFIG_FILE_PATH, 0o600).catch(() => {});

    const providerLabel =
      providerSetting === "gemini"
        ? `Google Gemini (${geminiModel})`
        : providerSetting === "ollama"
        ? `Lokales Ollama (${ollamaModel})`
        : "Automatisch";

    await logActivity({
      bereich: "ADMIN",
      aktion: "SETTINGS_UPDATE",
      beschreibung: `Foto-Abbuchung KI-Backend auf "${providerLabel}" umgestellt.`,
      details: `Provider: ${providerSetting} | Gemini: ${geminiModel} (${keyChangeNote}) | Ollama: ${ollamaModel} (${normalizedOllamaUrl})`,
    });

    revalidatePath("/admin");
    revalidatePath("/monteur");
    revalidatePath("/techniker");
    revalidatePath("/office");

    const updatedConfig = await getResolvedScanConfig();
    return { success: true, config: updatedConfig };
  } catch (err: unknown) {
    console.error("Fehler beim Speichern der Foto-Scan-Konfiguration:", err);
    return {
      success: false,
      error: "Konfiguration konnte nicht gespeichert werden (Schreibrechte im Projektordner prüfen).",
    };
  }
}

async function fetchAvailableGeminiModels(apiKey: string, signal: AbortSignal): Promise<string[]> {
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`,
      { method: "GET", signal }
    );
    if (!res.ok) return [];
    const data = (await res.json()) as {
      models?: Array<{ name?: unknown; supportedGenerationMethods?: unknown }>;
    };
    if (!Array.isArray(data?.models)) return [];
    return data.models
      .filter((m) => {
        const methods = Array.isArray(m?.supportedGenerationMethods) ? m.supportedGenerationMethods : [];
        const name = typeof m?.name === "string" ? m.name : "";
        return (
          methods.includes("generateContent") &&
          name.startsWith("models/gemini-") &&
          !name.includes("embedding") &&
          !name.includes("tts") &&
          !name.includes("image-generation")
        );
      })
      .map((m) => String(m.name).replace(/^models\//, ""))
      .slice(0, 10);
  } catch {
    return [];
  }
}

/**
 * Prüft im Admin-Bereich live, ob Gemini API oder lokales Ollama erreichbar ist.
 */
export async function testFotoScanProviderConnection(
  provider: FotoScanProvider,
  overrides?: { geminiApiKey?: string; geminiModel?: string; ollamaBaseUrl?: string; ollamaModel?: string }
): Promise<TestFotoScanConnectionResult> {
  const auth = await requireAuth(["ADMIN"]);
  if (!auth.ok) {
    return { success: false, message: auth.error };
  }

  const current = await getResolvedScanConfig();

  if (provider === "gemini") {
    const typedKey = overrides?.geminiApiKey?.trim() || "";
    const stored = await getEffectiveGeminiApiKey();
    const apiKey = typedKey || stored.key;
    if (!apiKey) {
      return {
        success: false,
        message: "Bitte zuerst oben einen Gemini API-Key eintragen (und speichern oder direkt testen).",
      };
    }

    const model = (overrides?.geminiModel?.trim() || current.geminiModel).replace(/^models\//, "");
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10_000);
    try {
      const [res, availableModels] = await Promise.all([
        fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}?key=${encodeURIComponent(apiKey)}`,
          { method: "GET", signal: controller.signal }
        ),
        fetchAvailableGeminiModels(apiKey, controller.signal),
      ]);

      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          return { success: false, message: "Der Gemini API-Key wurde von Google abgelehnt (401/403)." };
        }
        if (res.status === 404) {
          return {
            success: false,
            message: `Gemini-Modell "${model}" ist nicht verfügbar. Wähle unten ein verfügbares Modell (z.B. ${DEFAULT_GEMINI_MODEL}).`,
            installedModels: availableModels,
          };
        }
        return {
          success: false,
          message: `Gemini API antwortete mit HTTP ${res.status}.`,
          installedModels: availableModels,
        };
      }
      return {
        success: true,
        message: `Google Gemini API erreichbar – Modell "${model}" ist bereit.`,
        installedModels: availableModels,
      };
    } catch (err: unknown) {
      if (err instanceof Error && err.name === "AbortError") {
        return { success: false, message: "Zeitüberschreitung bei der Verbindung zu Google Gemini (10s)." };
      }
      return { success: false, message: "Keine Verbindung zur Google Gemini API möglich." };
    } finally {
      clearTimeout(timeout);
    }
  }

  // Ollama-Verbindungstest
  const baseUrl = (overrides?.ollamaBaseUrl?.trim() || current.ollamaBaseUrl).replace(/\/+$/, "");
  const model = overrides?.ollamaModel?.trim() || current.ollamaModel;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8_000);
  try {
    const res = await fetch(`${baseUrl}/api/tags`, { method: "GET", signal: controller.signal });
    if (!res.ok) {
      return { success: false, message: `Ollama unter ${baseUrl} antwortete mit HTTP ${res.status}.` };
    }
    const data = (await res.json()) as { models?: Array<{ name?: unknown }> };
    const installedModels = Array.isArray(data?.models)
      ? data.models.map((m) => (typeof m?.name === "string" ? m.name : "")).filter(Boolean)
      : [];

    const hasModel = installedModels.some(
      (m) => m === model || m === `${model}:latest` || m.startsWith(`${model}:`)
    );

    if (hasModel) {
      return {
        success: true,
        message: `Ollama erreichbar (${baseUrl}) – Modell "${model}" ist installiert und einsatzbereit.`,
        installedModels,
      };
    }

    return {
      success: false,
      message:
        installedModels.length > 0
          ? `Ollama läuft (${baseUrl}), aber "${model}" fehlt noch. Installieren mit: ollama pull ${model}`
          : `Ollama läuft (${baseUrl}), aber es ist noch kein Vision-Modell installiert. Auf dem Pi ausführen: ollama pull ${model}`,
      installedModels,
    };
  } catch (err: unknown) {
    if (err instanceof Error && err.name === "AbortError") {
      return { success: false, message: `Zeitüberschreitung bei Verbindung zu Ollama (${baseUrl}).` };
    }
    return {
      success: false,
      message: `Ollama ist unter ${baseUrl} nicht erreichbar. Prüfe auf dem Pi 5, ob Ollama installiert und gestartet ist.`,
    };
  } finally {
    clearTimeout(timeout);
  }
}

function normalizeTokenText(text: string): string {
  return text
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .replace(/(\d+)[\s-]*(nm|mm|cm|m|er|qmm|kanal)\b/g, "$1$2")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function extractUnitTokens(normalized: string): string[] {
  const matches = normalized.match(/\b\d+(?:nm|mm|cm|m|er|qmm|kanal)\b/g);
  return matches ? Array.from(new Set(matches)) : [];
}

/**
 * Deterministischer Fallback-Abgleich zwischen erkanntem Zettel-Text und Lagerkatalog.
 * Greift ein, wenn das Vision-Modell zwar den Text korrekt liest, aber keine oder eine ungültige varianteId liefert.
 */
function matchLineToCatalog(
  erkanntText: string,
  catalog: CatalogEntry[]
): { varianteId: number; score: number } | null {
  const normQuery = normalizeTokenText(erkanntText);
  if (!normQuery) return null;

  const queryTokens = normQuery.split(" ").filter((t) => t.length >= 2);
  if (queryTokens.length === 0) return null;

  const queryUnits = extractUnitTokens(normQuery);

  let bestMatch: { varianteId: number; score: number } | null = null;

  for (const entry of catalog) {
    const normArt = normalizeTokenText(entry.artikelnummer);
    if (normArt && normQuery.includes(normArt)) {
      return { varianteId: entry.varianteId, score: 100 };
    }

    const normMat = normalizeTokenText(entry.materialName);
    const normGr = normalizeTokenText(entry.groesseName);
    const normHersteller = entry.hersteller ? normalizeTokenText(entry.hersteller) : "";
    const combined = `${normMat} ${normGr} ${normHersteller}`.trim();
    const entryTokens = Array.from(new Set(combined.split(" ").filter((t) => t.length >= 2)));
    const entryUnits = extractUnitTokens(combined);

    // Wenn im erkannten Text z.B. "10nm" steht und die Variante "20nm" hat, nicht falsch zuordnen
    if (queryUnits.length > 0 && entryUnits.length > 0) {
      const sharesUnit = queryUnits.some((u) => entryUnits.includes(u));
      if (!sharesUnit) continue;
    }

    let score = 0;
    let matchedQueryTokens = 0;

    for (const qt of queryTokens) {
      if (entryTokens.includes(qt)) {
        score += qt.match(/^\d/) ? 30 : 22;
        matchedQueryTokens++;
      } else if (qt.length >= 4 && entryTokens.some((et) => et.includes(qt) || qt.includes(et))) {
        score += 12;
        matchedQueryTokens++;
      }
    }

    // Typische Handwerks-Synonyme: "motor" + "ebhz" -> "t5 ebhz", "motor" + "auto" -> "t5 auto"
    if (queryTokens.includes("motor") && normMat.startsWith("t5")) {
      score += 14;
    }
    if (normGr && normQuery.includes(normGr)) {
      score += 25;
    }
    if (normMat && normQuery.includes(normMat)) {
      score += 30;
    }

    // Mindestens 2 sinnvolle Treffer oder sehr klarer Hauptbegriff + passende Einheit
    const coverage = matchedQueryTokens / queryTokens.length;
    if (score >= 42 && (matchedQueryTokens >= 2 || (coverage >= 0.5 && score >= 50))) {
      if (!bestMatch || score > bestMatch.score) {
        bestMatch = { varianteId: entry.varianteId, score };
      }
    }
  }

  return bestMatch;
}

function buildVisionPrompt(catalog: CatalogEntry[]): string {
  const compactCatalog = catalog.map((c) => ({
    id: c.varianteId,
    material: c.materialName,
    groesse: c.groesseName,
    artNr: c.artikelnummer,
    ...(c.hersteller ? { hersteller: c.hersteller } : {}),
  }));

  return [
    "Du bist ein präziser Assistent zur Lager-Abbuchung für einen Handwerksbetrieb (Rolladen, Fenster, Markisen, Elektro).",
    "Du erhältst einen ZUGESCHNITTENEN Ausschnitt der Tabelle 'Materialverbrauch' und 'Menge' von einem Auftragszettel (oft deutsche Handschrift).",
    "",
    "STRENGE DATENSCHUTZ-REGEL:",
    "- Ignoriere und extrahiere NIEMALS Kundennamen, Adressen, Telefonnummern, Orte, Daten, Monteur-Namen, Preise oder Unterschriften, selbst wenn versehentlich etwas davon am Rand sichtbar ist.",
    "- Gib ausschließlich Materialbezeichnungen und Mengenangaben zurück.",
    "",
    "AUFGABE:",
    "1. Lies jede geschriebene Material-Zeile und die zugehörige Menge (z.B. '2x', '1x', '25x', '3 Stk.' -> ganze Zahl).",
    "2. Gleiche jede Zeile mit dem folgenden Lager-Katalog ab und setze 'varianteId' auf die passende 'id', WENN der Artikel eindeutig im Katalog existiert.",
    "   Beispiele für übliche Handwerker-Abkürzungen:",
    "   - 'Motor EBHZ 10NM' -> passt zu Material 'T5 Ebhz' mit Größe '10Nm'",
    "   - 'Motor EBHZ 20NM' -> passt zu Material 'T5 Ebhz' mit Größe '20Nm'",
    "   - 'Motor 10NM' -> passt zu 'T5' mit Größe '10Nm'",
    "   - 'Wandsender EBHZ' -> passt zu 'Wandsender' mit Größe 'Ebhz'",
    "3. WICHTIG: Wenn ein handgeschriebener Posten (z.B. 'Nieten 4x8', 'Federn Vorsatz', 'Kugellager 12mm', 'Motorhalter Sternkopf') NICHT im Katalog vorkommt, rate NICHT und setze 'varianteId': null!",
    "4. Ignoriere leere Tabellenzeilen und reine Spaltenüberschriften ('Materialverbrauch', 'Menge', 'Einzelpreis', 'Gesamtpreis').",
    "",
    "LAGER-KATALOG (JSON):",
    JSON.stringify(compactCatalog),
    "",
    "ANTWORT-FORMAT (ausschließlich gültiges JSON ohne Markdown-Erklärung):",
    '{',
    '  "positionen": [',
    '    {',
    '      "erkanntText": "Motor EBHZ 10NM",',
    '      "menge": 2,',
    '      "varianteId": 8,',
    '      "sicherheit": "hoch",',
    '      "hinweis": "T5 Ebhz (10Nm) zugeordnet"',
    '    }',
    '  ]',
    '}',
    "Erlaubte Werte für 'sicherheit': 'hoch', 'mittel', 'niedrig'.",
  ].join("\n");
}

function getErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err ?? "");
}

function getErrorCauseCode(err: unknown): string | undefined {
  if (typeof err === "object" && err !== null && "cause" in err) {
    const cause = (err as { cause?: unknown }).cause;
    if (typeof cause === "object" && cause !== null && "code" in cause) {
      const code = (cause as { code?: unknown }).code;
      return typeof code === "string" ? code : undefined;
    }
  }
  return undefined;
}

function extractJsonObject(rawText: string): unknown {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start !== -1 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1));
    }
    throw new Error("KI-Antwort enthielt kein gültiges JSON.");
  }
}

function sanitizeRecognizedText(text: unknown): string {
  const raw = String(text ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
  // Sicherheits-Filter: keine langen Sätze oder Telefonnummer-Muster übernehmen
  const withoutPhone = raw.replace(/\b0\d{2,5}[\s/-]\d{3,}\b/g, "").trim();
  return withoutPhone.slice(0, 90);
}

async function callGeminiVision(
  base64Data: string,
  mimeType: string,
  prompt: string,
  model: string,
  apiKey: string
): Promise<string> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 35_000);

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { text: prompt },
              {
                inline_data: {
                  mime_type: mimeType,
                  data: base64Data,
                },
              },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: "application/json",
        },
      }),
    });

    if (!response.ok) {
      const errBody = await response.text().catch(() => "");
      if (response.status === 401 || response.status === 403) {
        throw new Error("Gemini API-Key ungültig oder nicht berechtigt (im Admin unter 'Foto-Scan KI' prüfen).");
      }
      if (response.status === 429) {
        throw new Error("Gemini API-Limit erreicht. Bitte kurz warten oder auf lokales Ollama umschalten.");
      }
      throw new Error(`Gemini Vision API Fehler (HTTP ${response.status}): ${errBody.slice(0, 200)}`);
    }

    const data = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: unknown }> } }>;
    };
    const parts = data?.candidates?.[0]?.content?.parts;
    const text = Array.isArray(parts)
      ? parts.map((p) => (typeof p?.text === "string" ? p.text : "")).join("\n")
      : "";

    if (!text.trim()) {
      throw new Error("Gemini hat keine auswertbare Antwort geliefert.");
    }
    return text;
  } catch (err: unknown) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error("Zeitüberschreitung bei der Gemini-Analyse (35s). Bitte erneut versuchen.");
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

function buildOllamaCompactPrompt(): string {
  return [
    "Lies jede geschriebene Material-Zeile und die Menge (ganze Zahl, z.B. 2x -> 2) aus dieser Materialverbrauch-Tabelle.",
    "Ignoriere Spaltenüberschriften, leere Zeilen sowie etwaige Namen, Adressen, Telefonnummern oder Unterschriften.",
    'Antworte NUR als JSON: {"positionen":[{"erkanntText":"Motor EBHZ 10NM","menge":2}]}',
  ].join("\n");
}

async function callOllamaVision(
  base64Data: string,
  prompt: string,
  model: string,
  baseUrl: string
): Promise<string> {
  const endpoint = `${baseUrl}/api/chat`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 240_000);

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        stream: false,
        format: "json",
        keep_alive: "30m",
        options: {
          temperature: 0.1,
          num_predict: 380,
          num_ctx: 2048,
        },
        messages: [
          {
            role: "user",
            content: prompt,
            images: [base64Data],
          },
        ],
      }),
    });

    if (!response.ok) {
      const errBody = await response.text().catch(() => "");
      if (response.status === 404) {
        throw new Error(
          `Ollama-Modell "${model}" nicht gefunden. Auf dem Pi installieren mit: ollama pull ${model}`
        );
      }
      throw new Error(`Ollama Fehler (HTTP ${response.status}): ${errBody.slice(0, 200)}`);
    }

    const data = (await response.json()) as { message?: { content?: unknown } };
    const content = data?.message?.content;
    if (typeof content !== "string" || !content.trim()) {
      throw new Error("Ollama hat keine auswertbare Antwort zurückgegeben.");
    }
    return content;
  } catch (err: unknown) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error(
        "Zeitüberschreitung bei lokalem Ollama (240s). Tipp: Ausschnitt noch enger wählen oder im Admin kurz auf Gemini umschalten."
      );
    }
    if (getErrorCauseCode(err) === "ECONNREFUSED" || getErrorMessage(err).includes("fetch failed")) {
      throw new Error(
        `Lokales Ollama unter ${baseUrl} nicht erreichbar. Bitte prüfen, ob der Ollama-Dienst auf dem Raspberry Pi läuft.`
      );
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Analysiert einen bereits im Browser zugeschnittenen Ausschnitt der Materialverbrauch-Tabelle.
 * DATENSCHUTZ: Das Bild wird ausschließlich im Arbeitsspeicher verarbeitet und NIEMALS gespeichert oder geloggt.
 */
export async function analyzeAuftragszettelFoto(
  croppedImageDataUrl: string,
  requestedProvider?: FotoScanProviderSetting
): Promise<AnalyzeFotoResult> {
  const auth = await requireAuth(["TECHNIKER", "MONTEUR", "OFFICE", "ADMIN"]);
  if (!auth.ok) {
    return { success: false, error: auth.error };
  }

  if (typeof croppedImageDataUrl !== "string" || !croppedImageDataUrl.startsWith("data:image/")) {
    return { success: false, error: "Ungültiges Bildformat. Bitte ein Foto auswählen und zuschneiden." };
  }

  const match = croppedImageDataUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) {
    return { success: false, error: "Nur JPEG-, PNG- oder WebP-Ausschnitte werden unterstützt." };
  }

  const mimeType = match[1] === "image/jpg" ? "image/jpeg" : match[1];
  const base64Data = match[2].replace(/\s+/g, "");

  // Maximal ~5 MB Base64-Payload (zugeschnittene Tabelle ist typisch 100–400 KB)
  if (base64Data.length > 6_800_000) {
    return {
      success: false,
      error: "Der zugeschnittene Bildausschnitt ist zu groß. Bitte den Bereich enger zuschneiden.",
    };
  }

  const config = await getResolvedScanConfig();
  let chosenProvider: FotoScanProvider | null = null;

  // Nur Admin darf optional pro Aufruf übersteuern; sonst gilt zentral die Admin-/Env-Vorgabe
  const effectiveRequest = auth.user.role === "ADMIN" ? requestedProvider : undefined;

  if (effectiveRequest === "gemini") {
    if (!config.hasGeminiApiKey) {
      return {
        success: false,
        error: "Google Gemini ist nicht konfiguriert (API-Key bitte im Admin unter 'Foto-Scan KI' hinterlegen).",
      };
    }
    chosenProvider = "gemini";
  } else if (effectiveRequest === "ollama") {
    chosenProvider = "ollama";
  } else {
    chosenProvider = config.activeProvider;
  }

  if (!chosenProvider) {
    return {
      success: false,
      error:
        config.providerSetting === "gemini" && !config.hasGeminiApiKey
          ? "Im Admin-Bereich ist Google Gemini gewählt, aber es wurde noch kein Gemini API-Key eingetragen."
          : "Keine Foto-Erkennung konfiguriert. Der Admin kann unter 'Foto-Scan KI' direkt Gemini oder Ollama einrichten.",
    };
  }

  try {
    const materialien = await db.material.findMany({
      orderBy: { name: "asc" },
      include: {
        varianten: {
          include: {
            groesse: { select: { id: true, name: true } },
          },
          orderBy: { groesse: { name: "asc" } },
        },
      },
    });

    const catalog: CatalogEntry[] = [];
    const catalogById = new Map<number, CatalogEntry>();

    for (const mat of materialien) {
      for (const v of mat.varianten) {
        const entry: CatalogEntry = {
          varianteId: v.id,
          materialName: mat.name,
          groesseName: v.groesse.name,
          artikelnummer: v.artikelnummer,
          hersteller: mat.hersteller,
          lagerort: mat.lagerort ?? null,
          kategorie: mat.kategorie ?? "STANDARD",
          einheit: mat.einheit || "Stk.",
          istBestand: v.istBestand,
        };
        catalog.push(entry);
        catalogById.set(v.id, entry);
      }
    }

    let rawResponseText = "";
    let modelUsed = "";

    if (chosenProvider === "gemini") {
      const effectiveKey = await getEffectiveGeminiApiKey();
      if (!effectiveKey.key) {
        return {
          success: false,
          error: "Gemini API-Key fehlt. Bitte im Admin unter 'Foto-Scan KI' eintragen.",
        };
      }
      const prompt = buildVisionPrompt(catalog);
      modelUsed = config.geminiModel;
      rawResponseText = await callGeminiVision(
        base64Data,
        mimeType,
        prompt,
        config.geminiModel,
        effectiveKey.key
      );
    } else {
      // Für lokales Ollama (Pi 5 CPU): schlanker OCR-Prompt (~90% weniger Text-Tokens);
      // den Lagerkatalog-Abgleich übernimmt direkt danach unser deterministischer Matcher in <1 ms.
      const ollamaPrompt = buildOllamaCompactPrompt();
      modelUsed = config.ollamaModel;
      rawResponseText = await callOllamaVision(
        base64Data,
        ollamaPrompt,
        config.ollamaModel,
        config.ollamaBaseUrl
      );
    }

    const parsed = extractJsonObject(rawResponseText);
    const rawList: Array<Record<string, unknown>> =
      typeof parsed === "object" &&
      parsed !== null &&
      "positionen" in parsed &&
      Array.isArray((parsed as { positionen?: unknown }).positionen)
        ? ((parsed as { positionen: unknown[] }).positionen.filter(
            (e): e is Record<string, unknown> => typeof e === "object" && e !== null
          ))
        : Array.isArray(parsed)
        ? parsed.filter((e): e is Record<string, unknown> => typeof e === "object" && e !== null)
        : [];

    const items: RecognizedMaterialItem[] = [];

    rawList.forEach((entry, idx) => {
      const erkanntText = sanitizeRecognizedText(entry.erkanntText ?? entry.material ?? entry.name);
      if (!erkanntText) return;

      const parsedMenge = Number.parseInt(String(entry.menge ?? "1").replace(/[^\d]/g, ""), 10);
      const menge = Number.isFinite(parsedMenge) && parsedMenge > 0 ? Math.min(parsedMenge, 9999) : 1;

      const rawId = entry.varianteId !== null && entry.varianteId !== undefined ? Number(entry.varianteId) : null;
      let varianteId: number | null = rawId !== null && catalogById.has(rawId) ? rawId : null;

      let sicherheit: "hoch" | "mittel" | "niedrig" =
        entry.sicherheit === "hoch" || entry.sicherheit === "mittel" || entry.sicherheit === "niedrig"
          ? entry.sicherheit
          : varianteId !== null
          ? "mittel"
          : "niedrig";

      let hinweis: string | null =
        typeof entry.hinweis === "string" && entry.hinweis.trim()
          ? entry.hinweis.trim().slice(0, 120)
          : null;

      // Deterministischer Fallback-Abgleich falls Modell noch keine gültige ID geliefert hat
      if (varianteId === null) {
        const fallback = matchLineToCatalog(erkanntText, catalog);
        if (fallback) {
          varianteId = fallback.varianteId;
          sicherheit = fallback.score >= 70 ? "hoch" : "mittel";
          if (!hinweis) {
            hinweis = "Automatisch über Lagerkatalog abgeglichen – bitte prüfen";
          }
        } else {
          sicherheit = "niedrig";
          if (!hinweis) {
            hinweis = "Nicht im Lagerkatalog gefunden – manuell zuordnen oder abwählen";
          }
        }
      }

      items.push({
        tempId: `scan-${Date.now()}-${idx}`,
        erkanntText,
        menge,
        varianteId,
        sicherheit,
        hinweis,
      });
    });

    return {
      success: true,
      providerUsed: chosenProvider,
      modelUsed,
      items,
    };
  } catch (error: unknown) {
    const errMsg = getErrorMessage(error);
    console.error("Fehler bei der Foto-Materialerkennung:", errMsg);
    return {
      success: false,
      error:
        errMsg ||
        "Materialien konnten aus dem Bildausschnitt nicht erkannt werden. Bitte Ausschnitt prüfen.",
    };
  }
}

/**
 * Führt eine bestätigte Sammel-Abbuchung (Minus-Buchung / AUSGANG) atomar aus.
 * Schreibt für jede Position eine reguläre Buchung und einen ActivityLog-Eintrag (ohne Bild & ohne Kundendaten).
 */
export async function bookFotoAusgabeBatch(
  items: BatchAusgabeItemInput[]
): Promise<BatchAusgabeResult> {
  const auth = await requireAuth(["TECHNIKER", "MONTEUR", "OFFICE", "ADMIN"]);
  if (!auth.ok) {
    return { success: false, error: auth.error };
  }

  if (!Array.isArray(items) || items.length === 0) {
    return { success: false, error: "Keine Positionen zum Abbuchen ausgewählt." };
  }

  // Doppelte Varianten in derselben Buchung sauber zusammenfassen
  const aggregated = new Map<number, number>();
  for (const item of items) {
    const vId = Number(item?.varianteId);
    const menge = Number(item?.menge);
    if (!Number.isInteger(vId) || vId <= 0) {
      return { success: false, error: "Mindestens eine Position hat keine gültige Material-Variante." };
    }
    if (!Number.isInteger(menge) || menge <= 0 || menge > 99999) {
      return { success: false, error: "Alle Mengen müssen ganze Zahlen ab 1 sein." };
    }
    aggregated.set(vId, (aggregated.get(vId) || 0) + menge);
  }

  const varianteIds = Array.from(aggregated.keys());

  try {
    const summary = await db.$transaction(async (tx) => {
      const varianten = await tx.materialVariante.findMany({
        where: { id: { in: varianteIds } },
        include: {
          material: true,
          groesse: true,
        },
      });

      const byId = new Map(varianten.map((v) => [v.id, v]));

      // Erst alle Bestände prüfen (atomar: entweder alles oder nichts)
      for (const [vId, menge] of aggregated.entries()) {
        const variante = byId.get(vId);
        if (!variante) {
          throw new Error(`Material-Variante (ID ${vId}) wurde nicht gefunden.`);
        }
        if (variante.istBestand < menge) {
          const einheit = variante.material.einheit || "Stk.";
          throw new Error(
            `Nicht genügend Bestand für "${variante.material.name} (${variante.groesse.name})": Auf Lager ${variante.istBestand} ${einheit}, gewünscht ${menge} ${einheit}.`
          );
        }
      }

      const bookedSummary: NonNullable<BatchAusgabeResult["summary"]> = [];

      for (const [vId, menge] of aggregated.entries()) {
        const variante = byId.get(vId)!;
        const bestandVorher = variante.istBestand;
        const bestandNachher = bestandVorher - menge;
        const einheit = variante.material.einheit || "Stk.";

        await tx.materialVariante.update({
          where: { id: vId },
          data: { istBestand: bestandNachher },
        });

        await tx.buchung.create({
          data: {
            typ: "AUSGANG",
            menge,
            bestandVorher,
            bestandNachher,
            varianteId: vId,
          },
        });

        bookedSummary.push({
          varianteId: vId,
          materialName: variante.material.name,
          groesseName: variante.groesse.name,
          artikelnummer: variante.artikelnummer,
          menge,
          bestandVorher,
          bestandNachher,
          einheit,
        });
      }

      return bookedSummary;
    });

    const logBereich = auth.user.role === "OFFICE" ? "OFFICE" : "TECHNIKER";

    for (const entry of summary) {
      await logActivity({
        bereich: logBereich,
        aktion: "AUSGABE",
        beschreibung: `Foto-Abbuchung: ${entry.menge} ${entry.einheit} ${entry.materialName} (${entry.groesseName}) entnommen.`,
        details: `Art.-Nr: ${entry.artikelnummer} | Bestand: ${entry.bestandVorher} ${entry.einheit} ➔ ${entry.bestandNachher} ${entry.einheit} | Quelle: Foto-Abbuchung (Auftragszettel, ohne Bildspeicherung)`,
      });
    }

    revalidatePath("/");
    revalidatePath("/techniker");
    revalidatePath("/monteur");
    revalidatePath("/office");
    revalidatePath("/admin");

    const totalUnits = summary.reduce((acc, s) => acc + s.menge, 0);

    return {
      success: true,
      bookedCount: summary.length,
      totalUnits,
      summary,
    };
  } catch (error: unknown) {
    const errMsg = getErrorMessage(error);
    console.error("Fehler bei Foto-Sammelabbuchung:", errMsg);
    return {
      success: false,
      error: errMsg || "Die Sammel-Abbuchung konnte nicht durchgeführt werden.",
    };
  }
}
