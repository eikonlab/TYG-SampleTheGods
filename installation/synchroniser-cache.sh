#!/bin/bash
set -e

INSTALL_DIR="$(cd "$(dirname "$0")" && pwd)"
. "$INSTALL_DIR/load-env.sh"

if ! command -v npm >/dev/null 2>&1 && [ -s "$NVM_DIR/nvm.sh" ]; then
  . "$NVM_DIR/nvm.sh"
  nvm use default >/dev/null
fi

SESSION="${TYG_CACHE_SCREEN_SESSION:-tyg-cache}"
LOG_DIR="${TYG_CACHE_LOG_DIR:-$HOME/Library/Logs}"
LOG_FILE="$LOG_DIR/TYG-cache.log"
STATUS_FILE="$LOG_DIR/TYG-cache.status"

status_job() {
  echo "Session : $SESSION"
  if screen -list 2>/dev/null | grep -q "[.]$SESSION"; then
    echo "État    : en cours"
  else
    echo "État    : arrêté"
  fi
  [ -f "$STATUS_FILE" ] && echo "Résultat: $(cat "$STATUS_FILE")"
  [ -f "$LOG_FILE" ] && echo "Journal : $LOG_FILE"
}

case "${1:-start}" in
  attach)
    exec screen -r "$SESSION"
    ;;
  status)
    status_job
    exit 0
    ;;
  logs|tail)
    exec tail -f "$LOG_FILE"
    ;;
  stop)
    screen -S "$SESSION" -X quit 2>/dev/null || true
    echo "Conversion arrêtée. Les fichiers complets seront réutilisés au prochain lancement."
    exit 0
    ;;
  start)
    shift || true
    ;;
  *)
    set -- "$@"
    ;;
esac

if screen -list 2>/dev/null | grep -q "[.]$SESSION"; then
  echo "Une synchronisation est déjà en cours."
  echo "  voir  : $INSTALL_DIR/synchroniser-cache.sh attach"
  echo "  suivre: $INSTALL_DIR/synchroniser-cache.sh tail"
  exit 0
fi

if [ -z "${ARCHIVE_LOCAL_CACHE_DIR:-}" ]; then
  echo "ARCHIVE_LOCAL_CACHE_DIR manquant : copier .env.example vers installation/.env et choisir un dossier." >&2
  exit 1
fi

if [ ! -d "${ARCHIVE_MEDIA_DIR:-/Volumes/TYG-eikon/all-years}" ]; then
  echo "Le disque source doit être branché pour synchroniser le cache." >&2
  exit 1
fi

mkdir -p "$LOG_DIR"
: > "$LOG_FILE"
printf 'démarrée %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" > "$STATUS_FILE"

COMMAND_ARGS="$(printf '%q ' "$@")"
RUNNER="$INSTALL_DIR/.run-cache-local.sh"
cat > "$RUNNER" <<RUNNER
#!/bin/bash
set -o pipefail
cd "$PROJECT_DIR"
if caffeinate -dimsu npm run cache:local -- $COMMAND_ARGS; then
  printf 'terminée %s\n' "\$(date '+%Y-%m-%d %H:%M:%S')" > "$STATUS_FILE"
else
  code=\$?
  printf 'échouée (%s) %s\n' "\$code" "\$(date '+%Y-%m-%d %H:%M:%S')" > "$STATUS_FILE"
  exit "\$code"
fi
RUNNER
chmod 700 "$RUNNER"

screen -dmS "$SESSION" bash -lc \
  "$RUNNER 2>&1 | tee -a \"$LOG_FILE\""

echo "Synchronisation démarrée dans la session screen « $SESSION »."
echo "Le Mac restera éveillé et le SSH peut être fermé."
echo
echo "  progression : $INSTALL_DIR/synchroniser-cache.sh tail"
echo "  se connecter: $INSTALL_DIR/synchroniser-cache.sh attach"
echo "  état        : $INSTALL_DIR/synchroniser-cache.sh status"
echo "  arrêter     : $INSTALL_DIR/synchroniser-cache.sh stop"
echo "  journal     : $LOG_FILE"
