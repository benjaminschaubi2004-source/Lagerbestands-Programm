import nodemailer from "nodemailer";
import fs from "node:fs/promises";
import path from "node:path";

const DEFAULT_ADMIN_EMAIL = "adresseneingang@gmail.com";
const SENT_TRACKER_PATH = path.join(process.cwd(), ".meldung-mail-sent.json");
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

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

async function readSentIds(): Promise<number[]> {
  try {
    const raw = await fs.readFile(SENT_TRACKER_PATH, "utf-8");
    const parsed = JSON.parse(raw) as { sentIds?: unknown };
    if (!Array.isArray(parsed?.sentIds)) return [];
    return parsed.sentIds.filter((n): n is number => typeof n === "number" && Number.isInteger(n));
  } catch {
    return [];
  }
}

async function recordSentId(id: number): Promise<void> {
  try {
    const existing = await readSentIds();
    if (existing.includes(id)) return;
    const next = [...existing, id].slice(-MAX_TRACKED_IDS);
    await fs.writeFile(
      SENT_TRACKER_PATH,
      JSON.stringify({ sentIds: next, updatedAt: new Date().toISOString() }, null, 2) + "\n",
      "utf-8"
    );
  } catch (err) {
    console.warn("Hinweis: Konnte .meldung-mail-sent.json nicht aktualisieren:", err);
  }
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

  const persistedIds = await readSentIds();
  if (persistedIds.includes(meldungId)) {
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
    await recordSentId(meldungId);
    return { sent: false, reason: "duplicate_window" };
  }

  const host = process.env.SMTP_HOST?.trim();
  const port = Number(process.env.SMTP_PORT) || 587;
  const secure = process.env.SMTP_SECURE === "true" || port === 465;
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS?.trim();
  const from = process.env.SMTP_FROM?.trim() || user || "LagerLurch <noreply@lagerlurch.local>";
  const to =
    process.env.ADMIN_NOTIFY_EMAIL?.trim() ||
    process.env.NOTIFY_EMAIL_TO?.trim() ||
    DEFAULT_ADMIN_EMAIL;

  if (!host || !user || !pass) {
    console.warn(
      `[Admin-Mail] SMTP nicht konfiguriert (SMTP_HOST/SMTP_USER/SMTP_PASS fehlen) – Meldung #${meldungId} wurde gespeichert, aber nicht per E-Mail gesendet.`
    );
    return { sent: false, reason: "smtp_not_configured" };
  }

  // Vor dem Senden sperren, damit keine parallele Anfrage doppelt sendet
  inMemorySentIds.add(meldungId);
  recentFingerprints.set(fingerprint, now);

  try {
    const transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: { user, pass },
    });

    const katLabel = getKategorieLabel(meldung.kategorie);
    const prio = getPrioritaetBadge(meldung.prioritaet);
    const dateStr = (meldung.createdAt ? new Date(meldung.createdAt) : new Date()).toLocaleString(
      "de-DE",
      {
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
      `Kategorie:    ${katLabel}`,
      `Dringlichkeit: ${prio.label}`,
      `Bereich:      ${meldung.bereich}`,
      `Absender:     ${meldung.absenderName}`,
      `Zeitpunkt:    ${dateStr}`,
      `Betreff:      ${meldung.titel}`,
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
      from,
      to,
      subject,
      text: textBody,
      html: htmlBody,
    });

    await recordSentId(meldungId);
    return { sent: true };
  } catch (err) {
    // Bei temporärem Fehler Sperre wieder freigeben, aber Meldung selbst bleibt gespeichert
    inMemorySentIds.delete(meldungId);
    console.error(`[Admin-Mail] Fehler beim E-Mail-Versand für Meldung #${meldungId}:`, err);
    return { sent: false, reason: "smtp_error" };
  }
}
