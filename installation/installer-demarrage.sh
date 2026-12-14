#!/bin/bash
set -euo pipefail

INSTALL_DIR="$(cd "$(dirname "$0")" && pwd)"
. "$INSTALL_DIR/load-env.sh"

AGENTS_DIR="${HOME}/Library/LaunchAgents"
BACKUP_DIR="$AGENTS_DIR/TYG-old"
SERVER_LABEL="com.eikonlab.tyg.server"
CHROME_LABEL="com.eikonlab.tyg.chrome"
SERVER_PLIST="$AGENTS_DIR/$SERVER_LABEL.plist"
CHROME_PLIST="$AGENTS_DIR/$CHROME_LABEL.plist"
UID_VALUE="$(id -u)"
DRY_RUN=false

find_old_agents() {
  find "$AGENTS_DIR" -maxdepth 1 -type f -name '*.plist' -print 2>/dev/null |
    while IFS= read -r plist; do
      [ "$plist" = "$SERVER_PLIST" ] || [ "$plist" = "$CHROME_PLIST" ] && continue
      if grep -Eqi 'start-serveur|start-chrome|TYG-SampleTheGods|TYG-eikon' "$plist" 2>/dev/null; then
        printf '%s\n' "$plist"
      fi
    done
}

list_agents() {
  local profile="${TYG_CHROME_PROFILE:-$INSTALL_DIR/chrome-kiosque}"
  local url="${TYG_URL:-http://127.0.0.1:5173}"
  local maintenance="${TYG_KIOSK_MAINTENANCE_FILE:-$HOME/.tyg-kiosk-maintenance}"

  echo "Projet : $PROJECT_DIR"
  echo "URL    : $url"
  if curl --fail --silent --max-time 2 --output /dev/null "$url"; then
    echo "Serveur: disponible"
  else
    echo "Serveur: indisponible"
  fi
  if ps -ax -o command= | grep -F -- "--user-data-dir=$profile" | grep -qv grep; then
    echo "Chrome kiosque : processus présent"
  else
    echo "Chrome kiosque : processus absent"
  fi
  if [ -e "$maintenance" ]; then
    echo "Maintenance : ACTIVE ($maintenance)"
  else
    echo "Maintenance : inactive"
  fi
  echo "Anciens lanceurs TYG trouvés :"
  find_old_agents || true
  echo
  echo "Lanceurs actuels :"
  launchctl print "gui/$UID_VALUE/$SERVER_LABEL" 2>/dev/null | sed -n '1,12p' || echo "  $SERVER_LABEL : absent"
  launchctl print "gui/$UID_VALUE/$CHROME_LABEL" 2>/dev/null | sed -n '1,12p' || echo "  $CHROME_LABEL : absent"
}

if [ "${1:-}" = "--list" ]; then
  list_agents
  exit 0
fi
if [ "${1:-}" = "--dry-run" ]; then
  DRY_RUN=true
fi

for script in "$INSTALL_DIR/start-serveur.sh" "$INSTALL_DIR/start-chrome.sh"; do
  if [ ! -x "$script" ]; then
    echo "Script non exécutable : $script" >&2
    exit 1
  fi
done

mkdir -p "$AGENTS_DIR" "$BACKUP_DIR"
old_agents="$(find_old_agents || true)"
if [ -n "$old_agents" ]; then
  while IFS= read -r plist; do
    stamp="$(date '+%Y%m%d-%H%M%S')"
    backup="$BACKUP_DIR/$(basename "$plist").$stamp"
    echo "Ancien lanceur : $plist"
    if $DRY_RUN; then
      echo "  déchargement et sauvegarde simulés -> $backup"
      continue
    fi
    launchctl bootout "gui/$UID_VALUE" "$plist" 2>/dev/null || true
    mv "$plist" "$backup"
  done <<< "$old_agents"
fi

write_agent() {
  local label="$1"
  local plist="$2"
  local script="$3"
  local log="$4"

  echo "Lanceur : $label -> $script"
  if $DRY_RUN; then
    echo "  écriture simulée -> $plist"
    return
  fi

  cat > "$plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$label</string>
  <key>ProgramArguments</key>
  <array><string>$script</string></array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>5</integer>
  <key>StandardOutPath</key><string>$log.out.log</string>
  <key>StandardErrorPath</key><string>$log.err.log</string>
</dict>
</plist>
PLIST

  plutil -lint "$plist" >/dev/null
  launchctl bootout "gui/$UID_VALUE/$label" 2>/dev/null || \
    launchctl bootout "gui/$UID_VALUE" "$plist" 2>/dev/null || true

  local attempts=0
  while launchctl print "gui/$UID_VALUE/$label" >/dev/null 2>&1; do
    attempts=$((attempts + 1))
    [ "$attempts" -ge 10 ] && break
    sleep 0.5
  done

  local bootstrapped=false
  for attempts in 1 2 3 4 5; do
    if launchctl bootstrap "gui/$UID_VALUE" "$plist" 2>/dev/null; then
      bootstrapped=true
      break
    fi
    sleep 1
  done
  if [ "$bootstrapped" != true ]; then
    echo "Échec du bootstrap de $label. Tentative avec launchctl load…" >&2
    launchctl enable "gui/$UID_VALUE/$label"
    launchctl load -w "$plist"
  fi

  launchctl kickstart -k "gui/$UID_VALUE/$label"
  launchctl print "gui/$UID_VALUE/$label" >/dev/null
}

write_agent \
  "$SERVER_LABEL" \
  "$SERVER_PLIST" \
  "$INSTALL_DIR/start-serveur.sh" \
  "$HOME/Library/Logs/TYG-server"
write_agent \
  "$CHROME_LABEL" \
  "$CHROME_PLIST" \
  "$INSTALL_DIR/start-chrome.sh" \
  "$HOME/Library/Logs/TYG-chrome"

if $DRY_RUN; then
  echo
  echo "Aucun fichier n'a été modifié."
else
  echo
  echo "Démarrage installé. Journaux : ~/Library/Logs/TYG-*.log"
  echo "Vérification : installation/installer-demarrage.sh --list"
fi
