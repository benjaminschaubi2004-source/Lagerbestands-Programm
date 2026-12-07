#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# Lagerliste – Automatischer Netzwerk- & Gmail-Benachrichtiger (Raspberry Pi)
# ==============================================================================
# Richtet ein:
# 1. Sofort-Trigger beim Einstecken des LAN-Kabels / WLAN-Verbindung (NetworkManager)
# 2. 1-Minuten-Fangnetz per Cronjob (falls Internet nach dem Booten kurz braucht)
# Sendet garantiert nur EINMAL pro neuer Verbindung / IP-Wechsel!
# ==============================================================================

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_USER="${SUDO_USER:-$(whoami)}"
NODE_BIN="$(command -v node)"
SCRIPT_PATH="$APP_DIR/scripts/notify-network-mail.mjs"
LOG_FILE="$APP_DIR/network-notify.log"

echo "============================================================"
echo " Lagerliste Netzwerk-Benachrichtigung wird eingerichtet..."
echo " Projektordner : $APP_DIR"
echo " Benutzer      : $APP_USER"
echo " Node.js       : $NODE_BIN"
echo "============================================================"

if [ ! -f "$SCRIPT_PATH" ]; then
  echo "FEHLER: $SCRIPT_PATH wurde nicht gefunden!"
  exit 1
fi

chmod +x "$SCRIPT_PATH"

# 1. NetworkManager Dispatcher-Hook einrichten (reagiert sofort bei LAN-Kabel / WLAN)
if [ -d "/etc/NetworkManager/dispatcher.d" ]; then
  DISPATCHER_FILE="/etc/NetworkManager/dispatcher.d/99-lagerliste-ip-mail"
  sudo tee "$DISPATCHER_FILE" > /dev/null <<EOF
#!/bin/bash
INTERFACE="\$1"
ACTION="\$2"

case "\$ACTION" in
  up|dhcp4-change)
    # Kurz warten, damit Router-DNS & Internet bereit sind, dann im Hintergrund prüfen
    (sleep 6 && runuser -u $APP_USER -- $NODE_BIN "$SCRIPT_PATH" >> "$LOG_FILE" 2>&1) &
    ;;
  down|post-down)
    # Offline-Zustand merken, damit beim nächsten Einstecken wieder 1x gemailt wird
    (sleep 2 && runuser -u $APP_USER -- $NODE_BIN "$SCRIPT_PATH" >> "$LOG_FILE" 2>&1) &
    ;;
esac
EOF
  sudo chmod 755 "$DISPATCHER_FILE"
  echo "[OK] NetworkManager-Hook installiert: $DISPATCHER_FILE"
else
  echo "[INFO] /etc/NetworkManager/dispatcher.d nicht gefunden – nutze Cron-Überwachung."
fi

# 2. 1-Minuten-Cronjob als zuverlässiges Fangnetz (auch nach Neustart / Stromausfall)
CRON_LINE="* * * * * $NODE_BIN $SCRIPT_PATH >> $LOG_FILE 2>&1"
CURRENT_CRON="$(crontab -u "$APP_USER" -l 2>/dev/null || true)"
CLEAN_CRON="$(printf "%s\n" "$CURRENT_CRON" | grep -v "notify-network-mail.mjs" || true)"

{
  if [ -n "$CLEAN_CRON" ]; then
    printf "%s\n" "$CLEAN_CRON"
  fi
  printf "%s\n" "$CRON_LINE"
} | crontab -u "$APP_USER" -

echo "[OK] Cron-Überwachung aktiv (prüft jede Minute, sendet aber nur 1x pro neuer Verbindung)."

# 3. Prüfen, ob Gmail/SMTP bereits in .env eingetragen ist
if grep -q "^SMTP_USER=" "$APP_DIR/.env" 2>/dev/null && grep -q "^SMTP_PASS=" "$APP_DIR/.env" 2>/dev/null; then
  echo "[OK] SMTP-Daten in .env gefunden!"
  echo ""
  echo "Führe jetzt einmalig einen Testversand aus..."
  runuser -u "$APP_USER" -- "$NODE_BIN" "$SCRIPT_PATH" --test || true
else
  echo ""
  echo "WICHTIG: Trage jetzt noch deine Gmail-Daten in $APP_DIR/.env ein:"
  echo '  SMTP_HOST="smtp.gmail.com"'
  echo '  SMTP_PORT="465"'
  echo '  SMTP_SECURE="true"'
  echo '  SMTP_USER="deine.absender@gmail.com"'
  echo '  SMTP_PASS="dein-16-stelliges-google-app-passwort"'
  echo '  NOTIFY_EMAIL_TO="adresseneingang@gmail.com"'
  echo ""
  echo "Danach testen mit:"
  echo "  node $SCRIPT_PATH --test"
fi

echo ""
echo "Fertig! Dein Server meldet sich ab jetzt einmalig per E-Mail, sobald er sich mit einem Netzwerk verbindet."
