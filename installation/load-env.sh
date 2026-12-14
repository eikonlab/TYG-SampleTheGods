#!/bin/bash

INSTALL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [ -f "$INSTALL_DIR/.env" ]; then
  set -a
  . "$INSTALL_DIR/.env"
  set +a
fi

if [ -n "${TYG_PROJECT_DIR:-}" ] && [ -f "$TYG_PROJECT_DIR/package.json" ]; then
  PROJECT_DIR="$TYG_PROJECT_DIR"
elif [ -f "$INSTALL_DIR/../package.json" ]; then
  PROJECT_DIR="$(cd "$INSTALL_DIR/.." && pwd)"
elif [ -f "$INSTALL_DIR/TYG-SampleTheGods/package.json" ]; then
  PROJECT_DIR="$(cd "$INSTALL_DIR/TYG-SampleTheGods" && pwd)"
else
  echo "Projet TYG-SampleTheGods introuvable. Définir TYG_PROJECT_DIR dans installation/.env." >&2
  return 1 2>/dev/null || exit 1
fi

if [ -f "$PROJECT_DIR/.env" ]; then
  set -a
  . "$PROJECT_DIR/.env"
  set +a
fi

export TYG_PROJECT_DIR="$PROJECT_DIR"
export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
export PATH="$HOME/.volta/bin:$HOME/.local/share/mise/shims:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
