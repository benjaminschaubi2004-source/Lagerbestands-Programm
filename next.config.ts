import type { NextConfig } from "next";
import os from "node:os";

// Automatische Erkennung aller lokalen IPv4-Netzwerkadressen für LAN-Zugriff (z.B. Handy, Tablet, Werkstatt)
const localIps: string[] = [];
try {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    const ifaceList = interfaces[name];
    if (ifaceList) {
      for (const net of ifaceList) {
        if (net.family === "IPv4" && !net.internal) {
          localIps.push(net.address);
        }
      }
    }
  }
} catch {
  // Fallback
}

// Optionale zusätzliche Domains/Hosts aus .env (kommagetrennt, z.B. "pi5.tail12345.ts.net,lager.meinefirma.de")
const envAllowedOrigins = (process.env.ALLOWED_ORIGINS || "")
  .split(",")
  .map((entry) =>
    entry
      .trim()
      .replace(/^https?:\/\//i, "")
      .replace(/\/.*$/, "")
  )
  .filter(Boolean);

const allowedOriginsList = Array.from(
  new Set([
    ...localIps,
    ...localIps.map((ip) => `${ip}:3000`),
    ...envAllowedOrigins,
    "*.ts.net",
    "100.*.*.*",
    "100.*.*.*:3000",
    "192.168.178.97",
    "192.168.178.97:3000",
    "192.168.178.*",
    "192.168.178.*:3000",
    "192.168.0.*",
    "192.168.0.*:3000",
    "192.168.*.*",
    "192.168.*.*:3000",
    "10.*.*.*",
    "10.*.*.*:3000",
    "172.*.*.*",
    "172.*.*.*:3000",
    "localhost",
    "localhost:3000",
    "127.0.0.1",
    "127.0.0.1:3000",
    "*.local",
    "*.local:3000",
  ])
);

const nextConfig: NextConfig = {
  // Erlaubt Cross-Origin / LAN-Verbindungen im Entwicklungsmodus (behebt HMR WebSocket-Fehler bei IP-Zugriff)
  allowedDevOrigins: allowedOriginsList,

  // Erlaubt Server Actions über LAN-IPs (verhindert CSRF-Blockaden bei Button-Klicks) und erhöht das Upload-Limit für Fotos
  experimental: {
    serverActions: {
      allowedOrigins: allowedOriginsList,
      bodySizeLimit: "10mb",
    },
  },

  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
