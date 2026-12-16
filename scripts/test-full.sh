#!/bin/sh
set -eu

# Use the same Chromium for the bridge PDF tests and Playwright.
HERALD_BROWSER_BIN=$(node -p 'require("@playwright/test").chromium.executablePath()')
export HERALD_BROWSER_BIN
if [ ! -x "$HERALD_BROWSER_BIN" ]; then
  echo 'Install the test browser with npx playwright install chromium.' >&2
  exit 1
fi

npm test
HERALD_E2E_LIVE_FREEHIRE=1 exec npm run test:e2e
