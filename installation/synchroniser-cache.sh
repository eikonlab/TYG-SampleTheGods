#!/bin/bash
set -e

INSTALL_DIR="$(cd "$(dirname "$0")" && pwd)"
. "$INSTALL_DIR/load-env.sh"

if ! command -v npm >/dev/null 2>&1 && [ -s "$NVM_DIR/nvm.sh" ]; then
  . "$NVM_DIR/nvm.sh"
  nvm use default >/dev/null
fi

if [ -z "${ARCHIVE_LOCAL_CACHE_DIR:-}" ]; then
  echo "ARCHIVE_LOCAL_CACHE_DIR manquant : copier .env.example vers .env et choisir un dossier." >&2
  exit 1
fi

if [ ! -d "${ARCHIVE_MEDIA_DIR:-/Volumes/TYG-eikon/all-years}" ]; then
  echo "Le disque source doit être branché pour synchroniser le cache." >&2
  exit 1
fi

cd "$PROJECT_DIR"
exec npm run cache:local
