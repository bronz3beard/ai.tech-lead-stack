#!/bin/bash
# Runs the control-ladder CLI (packages/core/scripts/control-ladder.ts) with the
# stack's own tsx, keeping the caller's working directory.
#   ./scripts/control-ladder.sh validate (--base-ref <ref> | --base-file <path>) \
#     [--file <path>] [--today YYYY-MM-DD]
STACK_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
exec "$STACK_ROOT/node_modules/.bin/tsx" "$STACK_ROOT/packages/core/scripts/control-ladder.ts" "$@"
