#!/usr/bin/env sh
# Ensure rustup's cargo is on PATH (install used --no-modify-path).
export PATH="${HOME}/.cargo/bin:${PATH}"
if ! command -v cargo >/dev/null 2>&1; then
  echo "cargo not found. Install Rust: https://rustup.rs" >&2
  echo "Then re-open the terminal or: source \"\$HOME/.cargo/env\"" >&2
  exit 127
fi
exec "$@"
