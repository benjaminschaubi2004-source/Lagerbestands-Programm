#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import nodemailer from "nodemailer";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const APP_DIR = path.resolve(__dirname, "..");

// .env aus dem Projektverzeichnis laden
dotenv.config({ path: path.join(APP_DIR, ".env") });

const STATE_FILE = path.join(APP_DIR, ".network-notify-state.json");
const LOCK_FILE = path.join(APP_DIR, ".network-notify.lock");
const DEFAULT_NOTIFY_EMAIL_TO = "adresseneingang@gmail.com";

const args = new Set(process.argv.slice(2));
const IS_TEST = args.has("--test");
const IS_RESET = args.has("--reset");
const IS_FORCE = args.has("--force");

function acquireLock() {
  try {
    // Falls eine alte Lock-Datei (> 2 Minuten) hängen geblieben ist, aufräumen
    if (fs.existsSync(LOCK_FILE)) {
      const stat = fs.statSync(LOCK_FILE);
      if (Date.now() - stat.mtimeMs > 120_000) {
        fs.unlinkSync(LOCK_FILE);
      }
    }
    const fd = fs.openSync(LOCK_FILE, "wx");
    fs.writeFileSync(fd, `${process.pid}\n`);
    fs.closeSync(fd);
    return true;
  } catch {
    return false;
  }
}

function releaseLock() {
  try {
    if (fs.existsSync(LOCK_FILE)) {
      fs.unlinkSync(LOCK_FILE);
    }
  } catch {}
}

function readState() {
  try {
    if (!fs.existsSync(STATE_FILE)) {
      return { connected: false, signature: "", lastSentAt: null };
    }
    return JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
  } catch {
    return { connected: false, signature: "", lastSentAt: null };
  }
}

function writeState(state) {
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), "utf8");
}

function isUsableLocalIpv4(ip) {
  if (!ip) return false;
  if (ip.startsWith("127.")) return false;
  if (ip.startsWith("169.254.")) return false; // Link-Local (kein echtes DHCP)
  if (ip.startsWith("100.")) return false; // Tailscale CGNAT separat behandeln
  return true;
}

function getNetworkInfo() {
  const interfaces = os.networkInterfaces();
  const lan = [];
  const wlan = [];
  const other = [];
  const tailscaleIps = [];

  for (const [name, list] of Object.entries(interfaces)) {
    if (!list) continue;
    const lower = name.toLowerCase();

    for (const net of list) {
      if (net.family !== "IPv4" || net.internal) continue;

      if (lower.includes("tailscale") || net.address.startsWith("100.")) {
        tailscaleIps.push({ iface: name, ip: net.address });
        continue;
      }

      if (!isUsableLocalIpv4(net.address)) continue;

      if (
        lower.startsWith("eth") ||
        lower.startsWith("en") ||
        lower.includes("ethernet")
      ) {
        lan.push({ iface: name, ip: net.address });
      } else if (
        lower.startsWith("wlan") ||
        lower.startsWith("wl") ||
        lower.includes("wi-fi") ||
        lower.includes("wifi")
      ) {
        wlan.push({ iface: name, ip: net.address });
      } else if (!lower.startsWith("docker") && !lower.startsWith("br-") && !lower.startsWith("veth")) {
        other.push({ iface: name, ip: net.address });
      }
    }
  }

  // Optional: Tailscale-HTTPS-Adresse auslesen (falls Tailscale aktiv)
  let tailscaleDnsUrl = null;
  try {
    const raw = execSync("tailscale status --json", {
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 3000,
    }).toString("utf8");
    const parsed = JSON.parse(raw);
    const dnsName = parsed?.Self?.DNSName?.replace(/\.$/, "");
    if (dnsName) {
      tailscaleDnsUrl = `https://${dnsName}`;
    }
  } catch {
    // Tailscale nicht installiert oder nicht aktiv – ignorieren
  }

  // Sortieren für stabile Signatur
  lan.sort((a, b) => a.ip.localeCompare(b.ip));
  wlan.sort((a, b) => a.ip.localeCompare(b.ip));
  other.sort((a, b) => a.ip.localeCompare(b.ip));

  return {
    hostname: os.hostname(),
    lan,
    wlan,
    other,
    tailscaleIps,
    tailscaleDnsUrl,
  };
}

function buildMailContent(netInfo, port, isTest) {
  const primaryIp =
    netInfo.lan[0]?.ip || netInfo.wlan[0]?.ip || netInfo.other[0]?.ip || null;
  const primaryUrl = primaryIp ? `http://${primaryIp}:${port}` : null;
  const localHostUrl = `http://${netInfo.hostname.toLowerCase()}.local:${port}`;

  const nowStr = new Date().toLocaleString("de-DE", {
    timeZone: "Europe/Berlin",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

  const connectionTypes = [];
  if (netInfo.lan.length > 0) connectionTypes.push("LAN-Kabel");
  if (netInfo.wlan.length > 0) connectionTypes.push("WLAN");
  if (connectionTypes.length === 0 && netInfo.other.length > 0) {
    connectionTypes.push("Lokales Netzwerk");
  }

  const subjectPrefix = isTest ? "[TEST] " : "";
  const subject = `${subjectPrefix}Lagerliste-Server verbunden (${netInfo.hostname}) – ${primaryUrl || localHostUrl}`;

  // Klartext-Version
  const textLines = [
    isTest
      ? "TEST-BENACHRICHTIGUNG: Dein Lagerliste-Server kann erfolgreich E-Mails senden!"
      : "Dein Lagerliste-Server hat sich erfolgreich mit dem lokalen Netzwerk verbunden und ist jetzt erreichbar.",
    "",
    `Server-Name: ${netInfo.hostname}`,
    `Verbunden über: ${connectionTypes.join(" + ") || "Unbekannt"}`,
    `Zeitpunkt: ${nowStr}`,
    "",
    "=== ERREICHBARE ADRESSEN ===",
  ];

  if (netInfo.lan.length > 0) {
    netInfo.lan.forEach((entry) => {
      textLines.push(`• LAN-Kabel (${entry.iface}): http://${entry.ip}:${port}`);
    });
  }
  if (netInfo.wlan.length > 0) {
    netInfo.wlan.forEach((entry) => {
      textLines.push(`• WLAN (${entry.iface}): http://${entry.ip}:${port}`);
    });
  }
  if (netInfo.other.length > 0) {
    netInfo.other.forEach((entry) => {
      textLines.push(`• Netzwerk (${entry.iface}): http://${entry.ip}:${port}`);
    });
  }
  textLines.push(`• Netzwerkname (.local): ${localHostUrl}`);
  if (netInfo.tailscaleDnsUrl) {
    textLines.push(`• Von unterwegs (Tailscale): ${netInfo.tailscaleDnsUrl}`);
  }
  textLines.push("");
  textLines.push(
    "Hinweis: Diese E-Mail wird automatisch nur einmal pro neuer Netzwerkverbindung bzw. IP-Änderung versendet."
  );

  // HTML-Version (schön lesbar auf dem Handy in Gmail)
  const linkRows = [];
  netInfo.lan.forEach((entry) => {
    const url = `http://${entry.ip}:${port}`;
    linkRows.push(`
      <tr>
        <td style="padding:10px 12px;border-bottom:1px solid #e4e4e7;font-weight:700;color:#18181b;">🔌 LAN-Kabel (${entry.iface})</td>
        <td style="padding:10px 12px;border-bottom:1px solid #e4e4e7;">
          <a href="${url}" style="color:#4f46e5;font-weight:700;text-decoration:none;">${url}</a>
        </td>
      </tr>
    `);
  });
  netInfo.wlan.forEach((entry) => {
    const url = `http://${entry.ip}:${port}`;
    linkRows.push(`
      <tr>
        <td style="padding:10px 12px;border-bottom:1px solid #e4e4e7;font-weight:700;color:#18181b;">📶 WLAN (${entry.iface})</td>
        <td style="padding:10px 12px;border-bottom:1px solid #e4e4e7;">
          <a href="${url}" style="color:#4f46e5;font-weight:700;text-decoration:none;">${url}</a>
        </td>
      </tr>
    `);
  });
  netInfo.other.forEach((entry) => {
    const url = `http://${entry.ip}:${port}`;
    linkRows.push(`
      <tr>
        <td style="padding:10px 12px;border-bottom:1px solid #e4e4e7;font-weight:700;color:#18181b;">🌐 Netzwerk (${entry.iface})</td>
        <td style="padding:10px 12px;border-bottom:1px solid #e4e4e7;">
          <a href="${url}" style="color:#4f46e5;font-weight:700;text-decoration:none;">${url}</a>
        </td>
      </tr>
    `);
  });
  linkRows.push(`
    <tr>
      <td style="padding:10px 12px;border-bottom:1px solid #e4e4e7;font-weight:700;color:#18181b;">🏠 Netzwerkname</td>
      <td style="padding:10px 12px;border-bottom:1px solid #e4e4e7;">
        <a href="${localHostUrl}" style="color:#4f46e5;font-weight:700;text-decoration:none;">${localHostUrl}</a>
      </td>
    </tr>
  `);
  if (netInfo.tailscaleDnsUrl) {
    linkRows.push(`
      <tr>
        <td style="padding:10px 12px;font-weight:700;color:#18181b;">🌍 Unterwegs (Tailscale)</td>
        <td style="padding:10px 12px;">
          <a href="${netInfo.tailscaleDnsUrl}" style="color:#059669;font-weight:700;text-decoration:none;">${netInfo.tailscaleDnsUrl}</a>
        </td>
      </tr>
    `);
  }

  const html = `
    <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:600px;margin:0 auto;padding:20px;color:#18181b;">
      <div style="background:#4f46e5;color:#ffffff;padding:20px 24px;border-radius:16px 16px 0 0;">
        <h2 style="margin:0;font-size:20px;">🟢 Lagerliste-Server ist online</h2>
        <p style="margin:6px 0 0;font-size:13px;opacity:0.9;">
          Server: <strong>${netInfo.hostname}</strong> • ${connectionTypes.join(" + ")} • ${nowStr}
        </p>
      </div>
      <div style="background:#ffffff;border:1px solid #e4e4e7;border-top:none;border-radius:0 0 16px 16px;padding:20px 24px;">
        <p style="margin-top:0;font-size:14px;color:#3f3f46;">
          ${
            isTest
              ? "Dies ist eine <strong>Test-Nachricht</strong>. Dein Server kann erfolgreich E-Mails versenden."
              : "Dein Raspberry Pi hat sich mit dem lokalen Netzwerk verbunden. Alle Geräte im selben Router/WLAN können die Lagerliste jetzt über diese Adresse öffnen:"
          }
        </p>

        ${
          primaryUrl
            ? `<div style="margin:18px 0;text-align:center;">
                 <a href="${primaryUrl}" style="display:inline-block;background:#4f46e5;color:#ffffff;font-weight:700;font-size:16px;padding:12px 24px;border-radius:12px;text-decoration:none;">
                   Lagerliste öffnen: ${primaryUrl}
                 </a>
               </div>`
            : ""
        }

        <table style="width:100%;border-collapse:collapse;margin-top:16px;font-size:13px;background:#fafafa;border-radius:12px;overflow:hidden;">
          ${linkRows.join("")}
        </table>

        <p style="margin:18px 0 0;font-size:11px;color:#71717a;">
          Diese Nachricht wird automatisch nur <strong>einmal</strong> gesendet, sobald sich der Server neu verbindet oder eine neue IP-Adresse erhält.
        </p>
      </div>
    </div>
  `;

  return { subject, text: textLines.join("\n"), html };
}

async function main() {
  if (IS_RESET) {
    writeState({ connected: false, signature: "", lastSentAt: null });
    console.log("[NetNotify] Gespeicherter Netzwerk-Status zurückgesetzt.");
    return;
  }

  if (!acquireLock()) {
    console.log("[NetNotify] Ein anderer Prüflauf ist bereits aktiv – übersprungen.");
    return;
  }

  try {
    const port = process.env.SERVER_PORT?.trim() || "3000";
    const netInfo = getNetworkInfo();
    const hasLocalIp =
      netInfo.lan.length > 0 || netInfo.wlan.length > 0 || netInfo.other.length > 0;

    // Wenn offline (z.B. LAN-Kabel abgezogen): Zustand zurücksetzen, damit beim nächsten Einstecken wieder 1x gemailt wird
    if (!hasLocalIp && !IS_TEST) {
      const prev = readState();
      if (prev.connected) {
        writeState({
          connected: false,
          signature: "",
          lastSentAt: prev.lastSentAt || null,
          disconnectedAt: new Date().toISOString(),
        });
        console.log("[NetNotify] Keine lokale IP vorhanden – Status auf getrennt gesetzt.");
      }
      return;
    }

    const signature = JSON.stringify({
      lan: netInfo.lan.map((x) => x.ip),
      wlan: netInfo.wlan.map((x) => x.ip),
      other: netInfo.other.map((x) => x.ip),
    });

    const prevState = readState();

    // Bereits für exakt diese Verbindung & IPs gesendet -> nichts tun!
    if (!IS_TEST && !IS_FORCE && prevState.connected && prevState.signature === signature) {
      return;
    }

    // SMTP-Daten prüfen (Gmail-Standardwerte, falls SMTP_HOST nicht explizit gesetzt)
    const smtpUser = (process.env.SMTP_USER || process.env.GMAIL_USER || "").trim();
    const smtpPass = (process.env.SMTP_PASS || process.env.GMAIL_APP_PASSWORD || "")
      .replace(/\s+/g, "")
      .trim();
    const notifyTo = (process.env.NOTIFY_EMAIL_TO || DEFAULT_NOTIFY_EMAIL_TO).trim();
    const smtpHost = (process.env.SMTP_HOST || "smtp.gmail.com").trim();
    const smtpPort = Number(process.env.SMTP_PORT || 465);
    const smtpSecure =
      process.env.SMTP_SECURE !== undefined
        ? process.env.SMTP_SECURE === "true"
        : smtpPort === 465;

    if (!smtpUser || !smtpPass || !notifyTo) {
      console.error(
        "[NetNotify] E-Mail nicht konfiguriert. Bitte SMTP_USER, SMTP_PASS (Google App-Passwort) und NOTIFY_EMAIL_TO in .env eintragen."
      );
      process.exitCode = 1;
      return;
    }

    const transporter = nodemailer.createTransport({
      host: smtpHost,
      port: smtpPort,
      secure: smtpSecure,
      auth: {
        user: smtpUser,
        pass: smtpPass,
      },
      connectionTimeout: 15000,
      greetingTimeout: 15000,
      socketTimeout: 20000,
    });

    const { subject, text, html } = buildMailContent(netInfo, port, IS_TEST);

    await transporter.sendMail({
      from: process.env.SMTP_FROM?.trim() || `Lagerliste Server <${smtpUser}>`,
      to: notifyTo,
      subject,
      text,
      html,
    });

    console.log(
      `[NetNotify] E-Mail erfolgreich an ${notifyTo} gesendet (${
        IS_TEST ? "TEST" : signature
      }).`
    );

    if (!IS_TEST) {
      writeState({
        connected: true,
        signature,
        lastSentAt: new Date().toISOString(),
        lan: netInfo.lan,
        wlan: netInfo.wlan,
        tailscaleDnsUrl: netInfo.tailscaleDnsUrl,
      });
    }
  } catch (err) {
    console.error("[NetNotify] E-Mail-Versand fehlgeschlagen:", err?.message || err);
    process.exitCode = 1;
  } finally {
    releaseLock();
  }
}

main();
