#!/usr/bin/env bash
# Runs the reflexion loop (packages/core/scripts/reflexion-loop.ts). Keeps the
# caller's cwd, so --repo defaults to the linked project. Usage: see the CLI.
set -euo pipefail
STACK_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
exec "$STACK_ROOT/node_modules/.bin/tsx" \
  "$STACK_ROOT/packages/core/scripts/reflexion-loop.ts" "$@"
