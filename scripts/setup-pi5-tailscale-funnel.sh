#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# Lagerliste – Raspberry Pi 5 Setup mit Tailscale Funnel (Version B: Öffentlich)
# ==============================================================================
# Verwendung (als normaler Benutzer, NICHT mit sudo davor):
#   bash scripts/setup-pi5-tailscale-funnel.sh
# ==============================================================================

if [ "${EUID:-$(id -u)}" -eq 0 ]; then
  echo "❌ Bitte das Skript als normaler Benutzer ausführen (nicht mit 'sudo bash ...')."
  echo "   Das Skript fragt bei Bedarf automatisch nach sudo."
  exit 1
fi

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_USER="$(whoami)"
APP_PORT="${PORT:-3000}"
APP_HOST="${HOST:-127.0.0.1}"
SERVICE_NAME="lagerliste"

echo "======================================================================"
echo "🚀 Lagerliste Setup: Raspberry Pi 5 + Tailscale Funnel (Öffentlich)"
echo "   Projektordner: ${APP_DIR}"
echo "   Benutzer:      ${APP_USER}"
echo "   Lokaler Port:  ${APP_HOST}:${APP_PORT}"
echo "======================================================================"
echo

# 1. Node.js prüfen (benötigt Node >= 20)
echo "▶ [1/6] Prüfe Node.js..."
NEED_NODE=false
if ! command -v node >/dev/null 2>&1; then
  NEED_NODE=true
else
  NODE_MAJOR="$(node -v | sed -E 's/^v([0-9]+).*/\1/')"
  if [ "${NODE_MAJOR}" -lt 20 ]; then
    NEED_NODE=true
  fi
fi

if [ "${NEED_NODE}" = true ]; then
  echo "   Installiere Node.js 22 LTS..."
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi
echo "   ✓ Node $(node -v) / npm $(npm -v)"
echo

# 2. .env prüfen & Sicherheitsvariablen setzen
echo "▶ [2/6] Prüfe .env Konfiguration..."
ENV_FILE="${APP_DIR}/.env"
if [ ! -f "${ENV_FILE}" ]; then
  echo "❌ Keine .env Datei in ${APP_DIR} gefunden!"
  echo "   Bitte zuerst erstellen:"
  echo "     cp .env.example .env"
  echo "     nano .env   # mindestens DATABASE_URL eintragen"
  echo "   Danach dieses Skript erneut ausführen."
  exit 1
fi

if ! grep -qE '^DATABASE_URL=' "${ENV_FILE}"; then
  echo "❌ In ${ENV_FILE} fehlt DATABASE_URL. Bitte eintragen und erneut starten."
  exit 1
fi

# SESSION_SECRET automatisch generieren, falls fehlend oder Platzhalter
if ! grep -qE '^SESSION_SECRET=' "${ENV_FILE}" || grep -q 'bitte-mit-openssl-rand-hex-32-ersetzen' "${ENV_FILE}"; then
  NEW_SECRET="$(openssl rand -hex 32)"
  if grep -qE '^SESSION_SECRET=' "${ENV_FILE}"; then
    sed -i "s|^SESSION_SECRET=.*|SESSION_SECRET=\"${NEW_SECRET}\"|" "${ENV_FILE}"
  else
    printf '\nSESSION_SECRET="%s"\n' "${NEW_SECRET}" >> "${ENV_FILE}"
  fi
  echo "   ✓ Sicheres SESSION_SECRET automatisch in .env gesetzt."
else
  echo "   ✓ SESSION_SECRET bereits vorhanden."
fi

# Localhost-Login-Bypass für den öffentlichen Betrieb deaktivieren
if ! grep -qE '^DISABLE_LOCALHOST_BYPASS=' "${ENV_FILE}"; then
  printf 'DISABLE_LOCALHOST_BYPASS="true"\n' >> "${ENV_FILE}"
  echo "   ✓ DISABLE_LOCALHOST_BYPASS=\"true\" in .env ergänzt."
else
  sed -i 's|^DISABLE_LOCALHOST_BYPASS=.*|DISABLE_LOCALHOST_BYPASS="true"|' "${ENV_FILE}"
  echo "   ✓ DISABLE_LOCALHOST_BYPASS=\"true\" aktiviert."
fi
echo

# 3. Abhängigkeiten installieren & Produktions-Build erstellen
echo "▶ [3/6] Installiere Pakete & baue Next.js Produktions-Build..."
cd "${APP_DIR}"
npm ci
npm run build
echo "   ✓ Build erfolgreich."
echo

# 4. Systemd-Dienst einrichten (Autostart nach Reboot & automatischer Neustart)
echo "▶ [4/6] Richte systemd-Dienst '${SERVICE_NAME}.service' ein..."
NPM_BIN="$(command -v npm)"
NODE_BIN_DIR="$(dirname "$(command -v node)")"

sudo tee "/etc/systemd/system/${SERVICE_NAME}.service" >/dev/null <<EOF
[Unit]
Description=Lagerliste Next.js Produktionsserver
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=${APP_USER}
WorkingDirectory=${APP_DIR}
Environment=NODE_ENV=production
Environment=PORT=${APP_PORT}
Environment=PATH=${NODE_BIN_DIR}:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
ExecStart=${NPM_BIN} run start -- -H ${APP_HOST} -p ${APP_PORT}
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable "${SERVICE_NAME}"
sudo systemctl restart "${SERVICE_NAME}"

echo "   Warte kurz auf App-Start..."
for i in $(seq 1 15); do
  if curl -fsS "http://${APP_HOST}:${APP_PORT}" >/dev/null 2>&1; then
    echo "   ✓ App läuft lokal auf http://${APP_HOST}:${APP_PORT}"
    break
  fi
  sleep 1
  if [ "${i}" -eq 15 ]; then
    echo "⚠️  App antwortet noch nicht auf Port ${APP_PORT}. Prüfe Logs mit:"
    echo "   sudo journalctl -u ${SERVICE_NAME} -n 50 --no-pager"
  fi
done
echo

# 5. Tailscale installieren & verbinden
echo "▶ [5/6] Prüfe Tailscale..."
if ! command -v tailscale >/dev/null 2>&1; then
  echo "   Installiere Tailscale..."
  curl -fsSL https://tailscale.com/install.sh | sh
fi

if ! tailscale status >/dev/null 2>&1; then
  echo "   Verbinde Raspberry Pi mit deinem Tailscale-Account (Link im Browser öffnen)..."
  sudo tailscale up
fi
echo "   ✓ Tailscale ist verbunden."
echo

# 6. Tailscale Funnel (Öffentliches HTTPS) dauerhaft einschalten
echo "▶ [6/6] Aktiviere Tailscale Funnel (öffentlicher HTTPS-Zugriff)..."
echo "   Hinweis: Falls Funnel noch nicht im Tailscale-Dashboard aktiviert ist,"
echo "   zeigt Tailscale gleich einen Link an – diesen im Browser öffnen und bestätigen."
sudo tailscale funnel --bg "${APP_PORT}"

echo
echo "======================================================================"
echo "✅ Fertig! Deine Lagerliste ist jetzt öffentlich über HTTPS erreichbar."
echo "======================================================================"
echo
echo "🌐 Aktueller Funnel-Status & öffentliche URL:"
tailscale funnel status || true
echo
echo "🛠️  Nützliche Befehle für später:"
echo "   App-Status:      sudo systemctl status ${SERVICE_NAME}"
echo "   App-Logs:        sudo journalctl -u ${SERVICE_NAME} -f"
echo "   App neu starten: sudo systemctl restart ${SERVICE_NAME}"
echo "   Funnel stoppen:  sudo tailscale funnel off"
echo
echo "🔒 Bitte im Inkognito-Fenster (über Mobilfunk) testen:"
echo "   1. Öffentliche https://...ts.net URL aufrufen -> Login-Maske muss erscheinen."
echo "   2. Einloggen & eine Test-Aktion durchführen -> bestätigt Cookies & Server Actions."
