#!/usr/bin/env sh
# Used as Tauri beforeDevCommand. Reuse Vite if npm start already owns :1420.
set -e
URL="${HERALD_DEV_URL:-${PROJECT_X_DEV_URL:-http://127.0.0.1:1420}}"

if curl -sf "$URL" >/dev/null 2>&1; then
  echo "Vite already running at $URL — reusing (from npm start or another terminal)"
  # Stay alive while that server is up so Tauri does not treat beforeDevCommand as failed.
  while curl -sf "$URL" >/dev/null 2>&1; do
    sleep 2
  done
  echo "Vite at $URL went away."
  exit 1
fi

exec npm run dev
