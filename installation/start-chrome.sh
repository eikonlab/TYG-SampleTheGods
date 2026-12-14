#!/bin/bash
set -eu

INSTALL_DIR="$(cd "$(dirname "$0")" && pwd)"
. "$INSTALL_DIR/load-env.sh"

URL="${TYG_URL:-http://127.0.0.1:5173}"
CHROME_APP="${TYG_CHROME_APP:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
CHROME_PROFILE="${TYG_CHROME_PROFILE:-$INSTALL_DIR/chrome-kiosque}"
REFOCUS_INTERVAL="${TYG_KIOSK_REFOCUS_INTERVAL:-2}"
REFOCUS_COOLDOWN="${TYG_KIOSK_REFOCUS_COOLDOWN:-15}"
MAINTENANCE_FILE="${TYG_KIOSK_MAINTENANCE_FILE:-$HOME/.tyg-kiosk-maintenance}"
last_focus_action=0
last_automation_warning=0

foreground_chrome() {
  local output
  output="$(osascript -e 'tell application "System Events" to get name of first application process whose frontmost is true' 2>/dev/null)" || return 1
  printf '%s' "$output"
}

activate_chrome() {
  osascript -e 'tell application "Google Chrome" to activate' >/dev/null 2>&1
}

front_window_url() {
  osascript \
    -e 'tell application "Google Chrome"' \
    -e 'if (count of windows) is 0 then return ""' \
    -e 'URL of active tab of front window' \
    -e 'end tell' 2>/dev/null || true
}

start_chrome() {
  "$CHROME_APP" \
    --kiosk \
    --autoplay-policy=no-user-gesture-required \
    --noerrdialogs \
    --disable-session-crashed-bubble \
    --disable-infobars \
    --no-first-run \
    --user-data-dir="$CHROME_PROFILE" \
    "$URL" &
  CHROME_PID=$!
}

open_kiosk_url() {
  osascript -e "tell application \"Google Chrome\" to open location \"$URL\"" >/dev/null 2>&1
  activate_chrome
}

kiosk_running() {
  ps -ax -o command= |
    grep -F -- "--user-data-dir=$CHROME_PROFILE" |
    grep -qv grep
}

while true; do
  until curl --fail --silent --max-time 2 --output /dev/null "$URL"; do
    sleep 2
  done

  CHROME_PID=""
  if kiosk_running; then
    echo "$(date '+%Y-%m-%d %H:%M:%S') Session kiosque existante détectée."
  else
    start_chrome
  fi

  while { [ -n "$CHROME_PID" ] && kill -0 "$CHROME_PID" 2>/dev/null; } || kiosk_running; do
    current_app="$(foreground_chrome || true)"
    now="$(date +%s)"
    if [ -z "$current_app" ]; then
      if [ "$now" -ge "$((last_automation_warning + 60))" ]; then
        echo "$(date '+%Y-%m-%d %H:%M:%S') Focus macOS indisponible : autoriser l’Automatisation/Accessibilité."
        last_automation_warning=$now
      fi
      sleep "$REFOCUS_INTERVAL"
      continue
    fi

    if [ ! -e "$MAINTENANCE_FILE" ] && [ "$current_app" != "Google Chrome" ]; then
      if [ "$now" -ge "$((last_focus_action + REFOCUS_COOLDOWN))" ]; then
        activate_chrome || true
        last_focus_action=$now
      fi
    elif [ ! -e "$MAINTENANCE_FILE" ] && [ "$current_app" = "Google Chrome" ]; then
      current_url="$(front_window_url)"
      case "$current_url" in
        ""|"$URL"*) ;;
        *)
          if [ "$now" -ge "$((last_focus_action + REFOCUS_COOLDOWN))" ]; then
            open_kiosk_url || true
            last_focus_action=$now
          fi
          ;;
      esac
    fi
    sleep "$REFOCUS_INTERVAL"
  done

  if [ -n "$CHROME_PID" ]; then
    wait "$CHROME_PID" 2>/dev/null || true
  fi
  echo "$(date '+%Y-%m-%d %H:%M:%S') Chrome fermé ou arrêté ; relance dans 2 s."
  sleep 2
done
