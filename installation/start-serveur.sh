#!/bin/bash
set -e

INSTALL_DIR="$(cd "$(dirname "$0")" && pwd)"
. "$INSTALL_DIR/load-env.sh"

if ! command -v npm >/dev/null 2>&1 && [ -s "$NVM_DIR/nvm.sh" ]; then
  . "$NVM_DIR/nvm.sh"
  nvm use default >/dev/null
fi

if ! command -v npm >/dev/null 2>&1; then
  echo "npm introuvable : installe Node.js ou configure NVM/Homebrew." >&2
  exit 1
fi

MEDIA_DIR="${ARCHIVE_MEDIA_DIR:-/Volumes/TYG-eikon/all-years}"
cd "$PROJECT_DIR"

if npm run -s cache:ready >/dev/null 2>&1; then
  CACHE_DIR="$(npm run -s cache:ready)"
  echo "$(date '+%Y-%m-%d %H:%M:%S') Démarrage depuis le cache local $CACHE_DIR"
else
  if [ ! -d "$MEDIA_DIR" ]; then
    echo "$(date '+%Y-%m-%d %H:%M:%S') En attente du disque $MEDIA_DIR" >&2
  fi
  until [ -d "$MEDIA_DIR" ]; do
    sleep 2
  done
fi

exec npm run dev
