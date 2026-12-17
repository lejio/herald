#!/usr/bin/env sh
# Used as Tauri beforeDevCommand. Reuse Vite if npm start already owns :1420.
set -e

# Vite with host:false often binds [::1] only on macOS. Tauri's devUrl is
# http://localhost:1420, so probing only 127.0.0.1 misses a live server.
vite_reachable() {
  curl -sf --connect-timeout 1 --max-time 2 "$1" >/dev/null 2>&1
}

vite_up() {
  if [ -n "${HERALD_DEV_URL:-}" ] && vite_reachable "$HERALD_DEV_URL"; then
    REUSE_URL="$HERALD_DEV_URL"
    return 0
  fi
  if [ -n "${PROJECT_X_DEV_URL:-}" ] && vite_reachable "$PROJECT_X_DEV_URL"; then
    REUSE_URL="$PROJECT_X_DEV_URL"
    return 0
  fi
  for candidate in \
    "http://localhost:1420" \
    "http://127.0.0.1:1420" \
    "http://[::1]:1420"
  do
    if vite_reachable "$candidate"; then
      REUSE_URL="$candidate"
      return 0
    fi
  done
  return 1
}

if vite_up; then
  echo "Vite already running at $REUSE_URL — reusing (from npm start or another terminal)"
  # Stay alive while that server is up so Tauri does not treat beforeDevCommand as failed.
  while vite_up; do
    sleep 2
  done
  echo "Vite at $REUSE_URL went away."
  exit 1
fi

exec npm run dev
