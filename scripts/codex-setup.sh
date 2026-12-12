#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

node -e 'if (Number(process.versions.node.split(".")[0]) !== 24) { throw new Error("Use Node 24: nvm install && nvm use"); }'
npm ci
npm run skills:install
if command -v codex >/dev/null 2>&1; then
  npm run devtools:register
fi

# Browser binaries need network access during environment preparation.
# Set CODEX_INSTALL_SYSTEM_DEPS=1 on Linux when the environment permits apt/sudo.
if [[ "${CODEX_INSTALL_SYSTEM_DEPS:-0}" == "1" ]]; then
  node scripts/run-playwright.mjs install --with-deps chromium
else
  npm run browser:install
fi

npm run verify
echo 'Setup complete: source, Playwright, and Chrome DevTools MCP checks passed.'
