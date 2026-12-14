#!/usr/bin/env bash
# Inventories a repository's AI touchpoints (the eval-harness skill). Keeps the
# caller's cwd, so --root defaults to the linked project. Usage: see the CLI.
set -euo pipefail
STACK_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
exec "$STACK_ROOT/node_modules/.bin/tsx" \
  "$STACK_ROOT/packages/core/scripts/eval-harness.ts" "$@"
