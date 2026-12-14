#!/bin/bash
set -eu

INSTALL_DIR="$(cd "$(dirname "$0")" && pwd)"
. "$INSTALL_DIR/load-env.sh"

URL="${TYG_URL:-http://127.0.0.1:5173}"
CHROME_APP="${TYG_CHROME_APP:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
CHROME_PROFILE="${TYG_CHROME_PROFILE:-$INSTALL_DIR/chrome-kiosque}"

until curl --fail --silent --output /dev/null "$URL"; do
  sleep 2
done

exec "$CHROME_APP" \
  --kiosk \
  --autoplay-policy=no-user-gesture-required \
  --noerrdialogs \
  --disable-session-crashed-bubble \
  --disable-infobars \
  --no-first-run \
  --user-data-dir="$CHROME_PROFILE" \
  "$URL"
