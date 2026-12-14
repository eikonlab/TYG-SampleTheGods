#!/bin/bash
set -e

INSTALL_DIR="$(cd "$(dirname "$0")" && pwd)"
. "$INSTALL_DIR/load-env.sh"

if ! command -v npm >/dev/null 2>&1 && [ -s "$NVM_DIR/nvm.sh" ]; then
  . "$NVM_DIR/nvm.sh"
  nvm use default >/dev/null
fi

LOG_DIR="${TYG_CACHE_LOG_DIR:-$HOME/Library/Logs}"
LOG_FILE="$LOG_DIR/TYG-cache.log"
STATUS_FILE="$LOG_DIR/TYG-cache.status"
PID_FILE="$LOG_DIR/TYG-cache.pid"

status_job() {
  if [ -f "$PID_FILE" ] && kill -0 "$(cat "$PID_FILE")" 2>/dev/null; then
    echo "État    : en cours (PID $(cat "$PID_FILE"))"
  else
    echo "État    : arrêté"
  fi
  [ -f "$STATUS_FILE" ] && echo "Résultat: $(cat "$STATUS_FILE")"
  [ -f "$LOG_FILE" ] && echo "Journal : $LOG_FILE"
}

case "${1:-start}" in
  attach)
    echo "Aucune session interactive : suivre le journal avec « $0 tail »."
    exec tail -f "$LOG_FILE"
    ;;
  status)
    status_job
    exit 0
    ;;
  logs|tail)
    exec tail -f "$LOG_FILE"
    ;;
  stop)
    if [ -f "$PID_FILE" ]; then
      kill "$(cat "$PID_FILE")" 2>/dev/null || true
      rm -f "$PID_FILE"
    fi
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

if [ -f "$PID_FILE" ] && kill -0 "$(cat "$PID_FILE")" 2>/dev/null; then
  echo "Une synchronisation est déjà en cours."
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
caffeinate -dimsu npm run cache:local -- $COMMAND_ARGS &
child=\$!
trap 'kill "\$child" 2>/dev/null || true; rm -f "$PID_FILE"' EXIT INT TERM
wait "\$child"
code=\$?
if [ "\$code" -eq 0 ]; then
  printf 'terminée %s\n' "\$(date '+%Y-%m-%d %H:%M:%S')" > "$STATUS_FILE"
else
  printf 'échouée (%s) %s\n' "\$code" "\$(date '+%Y-%m-%d %H:%M:%S')" > "$STATUS_FILE"
  exit "\$code"
fi
RUNNER
chmod 700 "$RUNNER"

nohup "$RUNNER" >> "$LOG_FILE" 2>&1 </dev/null &
echo $! > "$PID_FILE"

echo "Synchronisation démarrée en arrière-plan (PID $(cat "$PID_FILE"))."
echo "Le Mac restera éveillé et le SSH peut être fermé."
echo
echo "  progression : $INSTALL_DIR/synchroniser-cache.sh tail"
echo "  état        : $INSTALL_DIR/synchroniser-cache.sh status"
echo "  arrêter     : $INSTALL_DIR/synchroniser-cache.sh stop"
echo "  journal     : $LOG_FILE"
