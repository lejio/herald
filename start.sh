#!/usr/bin/env sh
set -e
cd "$(dirname "$0")"
export PATH="${HOME}/.cargo/bin:${PATH}"
exec npm start
