#!/bin/bash

INSTALL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

load_env_file() {
  local file="$1"
  local line key value
  [ -f "$file" ] || return 0

  while IFS= read -r line || [ -n "$line" ]; do
    line="${line#"${line%%[![:space:]]*}"}"
    [ -z "$line" ] && continue
    case "$line" in \#*) continue ;; esac
    case "$line" in export[[:space:]]*) line="${line#export}" ; line="${line#"${line%%[![:space:]]*}"}" ;; esac
    case "$line" in
      *=*) key="${line%%=*}"; value="${line#*=}" ;;
      *) continue ;;
    esac

    key="${key%"${key##*[![:space:]]}"}"
    [[ "$key" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] || continue
    value="${value#"${value%%[![:space:]]*}"}"
    value="${value%"${value##*[![:space:]]}"}"
    if [[ "$value" == \"*\" && "$value" == *\" ]]; then
      value="${value:1:${#value}-2}"
    elif [[ "$value" == \'*\' && "$value" == *\' ]]; then
      value="${value:1:${#value}-2}"
    else
      value="${value%%[[:space:]]#*}"
    fi
    value="${value/#\~/$HOME}"
    value="${value//\$HOME/$HOME}"
    value="${value//\$\{HOME\}/$HOME}"
    printf -v "$key" '%s' "$value"
    export "$key"
  done < "$file"
}

if [ -f "$INSTALL_DIR/.env" ]; then
  load_env_file "$INSTALL_DIR/.env"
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
  load_env_file "$PROJECT_DIR/.env"
fi

export TYG_PROJECT_DIR="$PROJECT_DIR"
export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
export PATH="$HOME/.volta/bin:$HOME/.local/share/mise/shims:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
