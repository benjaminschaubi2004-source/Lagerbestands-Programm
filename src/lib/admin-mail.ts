import nodemailer from "nodemailer";
import fs from "node:fs/promises";
import path from "node:path";
import dotenv from "dotenv";

const DEFAULT_ADMIN_EMAIL = "adresseneingang@gmail.com";
const DEFAULT_SMTP_HOST = "smtp.gmail.com";
const DEFAULT_SMTP_PORT = 465;

const SENT_TRACKER_PATH = path.join(process.cwd(), ".meldung-mail-sent.json");
const CONFIG_PATH = path.join(process.cwd(), ".admin-mail-config.json");
const DOTENV_PATH = path.join(process.cwd(), ".env");
const MAX_TRACKED_IDS = 2000;
const DUPLICATE_WINDOW_MS = 60_000;

// In-Memory-Sperre verhindert parallele Doppelversendungen (z.B. Doppelklick / Race Condition)
const inMemorySentIds = new Set<number>();
const recentFingerprints = new Map<string, number>();

export interface AdminMeldungMailPayload {
  id: number;
  titel: string;
  kategorie: string;
  nachricht: string;
  bereich: string;
  absenderName: string;
  prioritaet: string;
  createdAt?: Date | string;
}

interface StoredAdminMailConfig {
  host?: string;
  port?: number;
  secure?: boolean;
  user?: string;
  pass?: string;
  from?: string;
  to?: string;
  updatedAt?: string;
}

interface TrackerState {
  sentIds: number[];
  lastSuccessAt?: string | null;
  lastError?: string | null;
  lastErrorAt?: string | null;
  updatedAt?: string;
}

export interface AdminMailSettingsPublic {
  isConfigured: boolean;
  source: "admin-ui" | "env" | "none";
  host: string;
  port: number;
  secure: boolean;
  user: string;
  hasPassword: boolean;
  to: string;
  from: string;
  lastSuccessAt: string | null;
  lastError: string | null;
  lastErrorAt: string | null;
}

export interface SaveAdminMailSettingsInput {
  host?: string;
  port?: number;
  secure?: boolean;
  user?: string;
  pass?: string;
  from?: string;
  to?: string;
}

interface ResolvedSmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
  to: string;
  source: "admin-ui" | "env" | "none";
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function normalizePass(raw: string | undefined): string {
  if (!raw) return "";
  // Google App-Passwörter enthalten oft Leerzeichen (xxxx xxxx xxxx xxxx) -> entfernen
  return raw.replace(/\s+/g, "").trim();
}

async function readStoredConfig(): Promise<StoredAdminMailConfig> {
  try {
    const raw = await fs.readFile(CONFIG_PATH, "utf-8");
    const parsed = JSON.parse(raw) as StoredAdminMailConfig;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

async function readDotenvFallback(): Promise<Record<string, string>> {
  try {
    const raw = await fs.readFile(DOTENV_PATH, "utf-8");
    return dotenv.parse(raw);
  } catch {
    return {};
  }
}

function pickEnvValue(
  key: string,
  dotenvMap: Record<string, string>
): string {
  const fromProcess = process.env[key]?.trim();
  if (fromProcess) return fromProcess;
  return dotenvMap[key]?.trim() || "";
}

async function resolveSmtpConfig(): Promise<ResolvedSmtpConfig> {
  const [stored, dotenvMap] = await Promise.all([
    readStoredConfig(),
    readDotenvFallback(),
  ]);

  const envUser =
    pickEnvValue("SMTP_USER", dotenvMap) ||
    pickEnvValue("GMAIL_USER", dotenvMap);
  const envPass = normalizePass(
    pickEnvValue("SMTP_PASS", dotenvMap) ||
      pickEnvValue("GMAIL_APP_PASSWORD", dotenvMap)
  );
  const envHost = pickEnvValue("SMTP_HOST", dotenvMap);
  const envPortRaw = pickEnvValue("SMTP_PORT", dotenvMap);
  const envSecureRaw = pickEnvValue("SMTP_SECURE", dotenvMap);
  const envFrom = pickEnvValue("SMTP_FROM", dotenvMap);
  const envTo =
    pickEnvValue("ADMIN_NOTIFY_EMAIL", dotenvMap) ||
    pickEnvValue("NOTIFY_EMAIL_TO", dotenvMap);

  const storedUser = stored.user?.trim() || "";
  const storedPass = normalizePass(stored.pass);
  const hasStoredCreds = Boolean(storedUser && storedPass);

  const user = storedUser || envUser;
  const pass = storedPass || envPass;
  const host = (stored.host?.trim() || envHost || DEFAULT_SMTP_HOST).trim();
  const parsedPort = Number(stored.port || envPortRaw || DEFAULT_SMTP_PORT);
  const port = Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : DEFAULT_SMTP_PORT;

  let secure: boolean;
  if (typeof stored.secure === "boolean") {
    secure = stored.secure;
  } else if (envSecureRaw !== "") {
    secure = envSecureRaw.toLowerCase() === "true";
  } else {
    secure = port === 465;
  }

  const to = (stored.to?.trim() || envTo || DEFAULT_ADMIN_EMAIL).trim();
  const from =
    stored.from?.trim() ||
    envFrom ||
    (user ? `LagerLurch <${user}>` : "LagerLurch <noreply@lagerlurch.local>");

  const source: "admin-ui" | "env" | "none" = hasStoredCreds
    ? "admin-ui"
    : user && pass
    ? "env"
    : "none";

  return { host, port, secure, user, pass, from, to, source };
}

async function readTrackerState(): Promise<TrackerState> {
  try {
    const raw = await fs.readFile(SENT_TRACKER_PATH, "utf-8");
    const parsed = JSON.parse(raw) as Partial<TrackerState>;
    const sentIds = Array.isArray(parsed?.sentIds)
      ? parsed.sentIds.filter((n): n is number => typeof n === "number" && Number.isInteger(n))
      : [];
    return {
      sentIds,
      lastSuccessAt: typeof parsed?.lastSuccessAt === "string" ? parsed.lastSuccessAt : null,
      lastError: typeof parsed?.lastError === "string" ? parsed.lastError : null,
      lastErrorAt: typeof parsed?.lastErrorAt === "string" ? parsed.lastErrorAt : null,
      updatedAt: typeof parsed?.updatedAt === "string" ? parsed.updatedAt : undefined,
    };
  } catch {
    return { sentIds: [], lastSuccessAt: null, lastError: null, lastErrorAt: null };
  }
}

async function writeTrackerState(state: TrackerState): Promise<void> {
  try {
    const next: TrackerState = {
      ...state,
      sentIds: state.sentIds.slice(-MAX_TRACKED_IDS),
      updatedAt: new Date().toISOString(),
    };
    await fs.writeFile(SENT_TRACKER_PATH, JSON.stringify(next, null, 2) + "\n", "utf-8");
  } catch (err) {
    console.warn("Hinweis: Konnte .meldung-mail-sent.json nicht aktualisieren:", err);
  }
}

async function recordSuccess(id?: number): Promise<void> {
  const current = await readTrackerState();
  const sentIds =
    typeof id === "number" && !current.sentIds.includes(id)
      ? [...current.sentIds, id]
      : current.sentIds;
  await writeTrackerState({
    ...current,
    sentIds,
    lastSuccessAt: new Date().toISOString(),
    lastError: null,
    lastErrorAt: null,
  });
}

async function recordError(errorMessage: string): Promise<void> {
  const current = await readTrackerState();
  await writeTrackerState({
    ...current,
    lastError: errorMessage.slice(0, 500),
    lastErrorAt: new Date().toISOString(),
  });
}

function createTransporter(cfg: ResolvedSmtpConfig) {
  return nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: { user: cfg.user, pass: cfg.pass },
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 20000,
  });
}

function getKategorieLabel(kategorie: string): string {
  switch (kategorie.toUpperCase()) {
    case "PROBLEM":
      return "Problem / Fehler";
    case "IDEE":
      return "Idee / Vorschlag";
    case "BESCHWERDE":
      return "Beschwerde / Anmerkung";
    default:
      return "Sonstiges";
  }
}

function getPrioritaetBadge(prioritaet: string): { label: string; bg: string; fg: string; border: string } {
  switch (prioritaet.toUpperCase()) {
    case "DRINGEND":
      return { label: "DRINGEND", bg: "#fee2e2", fg: "#991b1b", border: "#f87171" };
    case "WICHTIG":
      return { label: "WICHTIG", bg: "#fef3c7", fg: "#92400e", border: "#fbbf24" };
    default:
      return { label: "NORMAL", bg: "#e0e7ff", fg: "#3730a3", border: "#818cf8" };
  }
}

export async function getAdminMailSettingsPublic(): Promise<AdminMailSettingsPublic> {
  const [cfg, tracker] = await Promise.all([resolveSmtpConfig(), readTrackerState()]);
  return {
    isConfigured: Boolean(cfg.user && cfg.pass && cfg.to),
    source: cfg.source,
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    user: cfg.user,
    hasPassword: Boolean(cfg.pass),
    to: cfg.to,
    from: cfg.from,
    lastSuccessAt: tracker.lastSuccessAt ?? null,
    lastError: tracker.lastError ?? null,
    lastErrorAt: tracker.lastErrorAt ?? null,
  };
}

export async function saveAdminMailSettings(
  input: SaveAdminMailSettingsInput
): Promise<AdminMailSettingsPublic> {
  const existing = await readStoredConfig();
  const nextPort =
    input.port && Number.isFinite(Number(input.port)) && Number(input.port) > 0
      ? Number(input.port)
      : existing.port || DEFAULT_SMTP_PORT;

  const nextPass =
    input.pass !== undefined && input.pass.trim() !== ""
      ? normalizePass(input.pass)
      : existing.pass;

  const nextConfig: StoredAdminMailConfig = {
    host: (input.host?.trim() || existing.host || DEFAULT_SMTP_HOST).trim(),
    port: nextPort,
    secure: typeof input.secure === "boolean" ? input.secure : nextPort === 465,
    user: input.user !== undefined ? input.user.trim() : existing.user || "",
    pass: nextPass || "",
    from: input.from !== undefined ? input.from.trim() : existing.from || "",
    to: (input.to?.trim() || existing.to || DEFAULT_ADMIN_EMAIL).trim(),
    updatedAt: new Date().toISOString(),
  };

  await fs.writeFile(CONFIG_PATH, JSON.stringify(nextConfig, null, 2) + "\n", {
    encoding: "utf-8",
    mode: 0o600,
  });
  try {
    await fs.chmod(CONFIG_PATH, 0o600);
  } catch {}

  return getAdminMailSettingsPublic();
}

export async function sendAdminTestEmail(): Promise<{
  success: boolean;
  message: string;
}> {
  const cfg = await resolveSmtpConfig();
  if (!cfg.user || !cfg.pass) {
    const msg =
      "SMTP-Zugangsdaten fehlen (Absender-E-Mail und Google App-Passwort bitte hier oder in .env eintragen).";
    await recordError(msg);
    return { success: false, message: msg };
  }

  try {
    const transporter = createTransporter(cfg);
    const nowStr = new Date().toLocaleString("de-DE", {
      timeZone: "Europe/Berlin",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });

    await transporter.sendMail({
      from: cfg.from,
      to: cfg.to,
      subject: `[LagerLurch] Test-Benachrichtigung (${nowStr})`,
      text: `Dies ist eine Test-E-Mail aus LagerLurch.\n\nNeue Meldungen an den Admin und Fehlermeldungen werden ab sofort einmalig an ${cfg.to} gesendet.\n\nZeitpunkt: ${nowStr}`,
      html: `<div style="font-family:sans-serif;max-width:560px;margin:0 auto;padding:20px;border:1px solid #e5e7eb;border-radius:12px;">
        <h2 style="margin:0 0 8px 0;color:#16a34a;">✅ LagerLurch E-Mail-Versand funktioniert</h2>
        <p style="font-size:14px;color:#374151;line-height:1.5;">Neue Meldungen an den Admin und gemeldete Probleme werden ab sofort <strong>einmalig pro Nachricht</strong> an <strong>${escapeHtml(cfg.to)}</strong> gesendet.</p>
        <p style="font-size:12px;color:#6b7280;margin-top:16px;">Zeitpunkt: ${escapeHtml(nowStr)} · SMTP: ${escapeHtml(cfg.host)}:${cfg.port}</p>
      </div>`,
    });

    await recordSuccess();
    return {
      success: true,
      message: `Test-E-Mail wurde erfolgreich an ${cfg.to} gesendet!`,
    };
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : String(err);
    await recordError(errMsg);
    return {
      success: false,
      message: `SMTP-Fehler beim Senden (${cfg.host}:${cfg.port}): ${errMsg}`,
    };
  }
}

/**
 * Sendet pro neuer Admin-Meldung / Fehlermeldung GENAU EINMAL eine E-Mail an adresseneingang@gmail.com.
 * Blockiert oder scheitert niemals das Speichern der Meldung in der Datenbank.
 */
export async function sendAdminMeldungEmailOnce(
  meldung: AdminMeldungMailPayload
): Promise<{ sent: boolean; reason?: string }> {
  const meldungId = Number(meldung.id);
  if (!Number.isInteger(meldungId) || meldungId <= 0) {
    return { sent: false, reason: "invalid_id" };
  }

  // 1. Deduplizierung über eindeutige Meldung-ID (RAM + Datei)
  if (inMemorySentIds.has(meldungId)) {
    return { sent: false, reason: "already_sent_memory" };
  }

  const tracker = await readTrackerState();
  if (tracker.sentIds.includes(meldungId)) {
    inMemorySentIds.add(meldungId);
    return { sent: false, reason: "already_sent_disk" };
  }

  // 2. Kurzzeit-Schutz gegen Doppelklick mit identischem Inhalt innerhalb von 60 Sekunden
  const now = Date.now();
  for (const [key, ts] of recentFingerprints.entries()) {
    if (now - ts > DUPLICATE_WINDOW_MS) {
      recentFingerprints.delete(key);
    }
  }
  const fingerprint = `${meldung.bereich}|${meldung.absenderName}|${meldung.titel}|${meldung.nachricht}`;
  if (recentFingerprints.has(fingerprint)) {
    inMemorySentIds.add(meldungId);
    await writeTrackerState({
      ...tracker,
      sentIds: [...tracker.sentIds, meldungId],
    });
    return { sent: false, reason: "duplicate_window" };
  }

  const cfg = await resolveSmtpConfig();

  if (!cfg.user || !cfg.pass) {
    const msg =
      `SMTP nicht konfiguriert (Absender-E-Mail / App-Passwort fehlen) – Meldung #${meldungId} wurde gespeichert, aber nicht per E-Mail gesendet.`;
    console.warn(`[Admin-Mail] ${msg}`);
    await recordError(msg);
    return { sent: false, reason: "smtp_not_configured" };
  }

  // Vor dem Senden sperren, damit keine parallele Anfrage doppelt sendet
  inMemorySentIds.add(meldungId);
  recentFingerprints.set(fingerprint, now);

  try {
    const transporter = createTransporter(cfg);

    const katLabel = getKategorieLabel(meldung.kategorie);
    const prio = getPrioritaetBadge(meldung.prioritaet);
    const dateStr = (meldung.createdAt ? new Date(meldung.createdAt) : new Date()).toLocaleString(
      "de-DE",
      {
        timeZone: "Europe/Berlin",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }
    );

    const subject = `[LagerLurch] ${prio.label} – ${katLabel}: ${meldung.titel} (#${meldungId})`;

    const textBody = [
      `Neue Meldung an den Admin (#${meldungId})`,
      "=========================================",
      `Kategorie:     ${katLabel}`,
      `Dringlichkeit: ${prio.label}`,
      `Bereich:       ${meldung.bereich}`,
      `Absender:      ${meldung.absenderName}`,
      `Zeitpunkt:     ${dateStr}`,
      `Betreff:       ${meldung.titel}`,
      "",
      "Nachricht:",
      meldung.nachricht,
      "",
      "-----------------------------------------",
      "Automatische Benachrichtigung aus LagerLurch (einmalig pro Meldung).",
    ].join("\n");

    const htmlBody = `<!DOCTYPE html>
<html lang="de">
<head><meta charset="utf-8"><title>${escapeHtml(subject)}</title></head>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;background:#f3f4f6;margin:0;padding:24px;color:#111827;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width:640px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 4px 6px -1px rgba(0,0,0,0.08);">
    <tr>
      <td style="background:#dc2626;padding:20px 24px;color:#ffffff;">
        <div style="font-size:12px;opacity:0.9;font-weight:600;letter-spacing:0.04em;text-transform:uppercase;">LagerLurch · Admin-Benachrichtigung</div>
        <h1 style="margin:6px 0 0 0;font-size:18px;font-weight:800;">${escapeHtml(katLabel)}: ${escapeHtml(meldung.titel)}</h1>
      </td>
    </tr>
    <tr>
      <td style="padding:20px 24px;">
        <table width="100%" border="0" cellspacing="0" cellpadding="6" style="font-size:13px;border-collapse:collapse;margin-bottom:16px;">
          <tr>
            <td style="color:#6b7280;width:130px;font-weight:600;">Meldung-ID:</td>
            <td style="font-family:monospace;font-weight:700;">#${meldungId}</td>
          </tr>
          <tr>
            <td style="color:#6b7280;font-weight:600;">Dringlichkeit:</td>
            <td>
              <span style="display:inline-block;padding:2px 8px;border-radius:6px;font-size:11px;font-weight:800;background:${prio.bg};color:${prio.fg};border:1px solid ${prio.border};">
                ${escapeHtml(prio.label)}
              </span>
            </td>
          </tr>
          <tr>
            <td style="color:#6b7280;font-weight:600;">Bereich:</td>
            <td style="font-weight:700;">${escapeHtml(meldung.bereich)}</td>
          </tr>
          <tr>
            <td style="color:#6b7280;font-weight:600;">Absender:</td>
            <td style="font-weight:700;">${escapeHtml(meldung.absenderName)}</td>
          </tr>
          <tr>
            <td style="color:#6b7280;font-weight:600;">Zeitpunkt:</td>
            <td>${escapeHtml(dateStr)}</td>
          </tr>
        </table>
        <div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:10px;padding:14px 16px;font-size:14px;line-height:1.5;white-space:pre-wrap;">${escapeHtml(meldung.nachricht)}</div>
      </td>
    </tr>
    <tr>
      <td style="background:#f9fafb;padding:12px 24px;border-top:1px solid #e5e7eb;font-size:11px;color:#6b7280;text-align:center;">
        Automatische Benachrichtigung aus <strong>LagerLurch</strong> (wird pro Meldung nur einmalig gesendet).
      </td>
    </tr>
  </table>
</body>
</html>`;

    await transporter.sendMail({
      from: cfg.from,
      to: cfg.to,
      subject,
      text: textBody,
      html: htmlBody,
    });

    await recordSuccess(meldungId);
    console.log(`[Admin-Mail] E-Mail für Meldung #${meldungId} erfolgreich an ${cfg.to} gesendet.`);
    return { sent: true };
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : String(err);
    inMemorySentIds.delete(meldungId);
    recentFingerprints.delete(fingerprint);
    await recordError(`Meldung #${meldungId}: ${errMsg}`);
    console.error(`[Admin-Mail] Fehler beim E-Mail-Versand für Meldung #${meldungId}:`, errMsg);
    return { sent: false, reason: "smtp_error" };
  }
}
