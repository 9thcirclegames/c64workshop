#!/usr/bin/env bash
set -euo pipefail

cd /workspace

# Ensure git accepts the bind-mounted workspace regardless of host UID
git config --global --add safe.directory /workspace 2>/dev/null || true

# Configure GitHub Packages auth inside container when NODE_AUTH_TOKEN is provided
if [ -n "${NODE_AUTH_TOKEN:-}" ]; then
  printf "//npm.pkg.github.com/:_authToken=%s\n" "$NODE_AUTH_TOKEN" > /root/.npmrc
  chmod 600 /root/.npmrc
fi

# Sync node_modules inside the isolated Docker volume when package-lock.json changes
if [ -f package-lock.json ]; then
  LOCK_HASH="$(sha256sum package-lock.json | awk '{print $1}')"
  STAMP="/workspace/node_modules/.c64ws-lock-sha256"
  if [ ! -f "$STAMP" ] || [ "$(cat "$STAMP" 2>/dev/null)" != "$LOCK_HASH" ] || [ ! -x /workspace/node_modules/.bin/tsc ]; then
    echo "==> [c64workshop] Installing npm dependencies in container volume..."
    npm ci --no-audit --no-fund --legacy-peer-deps --omit=optional
    echo "$LOCK_HASH" > "$STAMP"
    touch /workspace/node_modules
  fi
fi

if [ "$#" -eq 0 ]; then
  exec /bin/bash
else
  exec "$@"
fi
