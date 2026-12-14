#!/bin/bash
# Runs the retro validator (packages/core/scripts/retro-validate.ts) with the
# stack's own tsx, keeping the caller's working directory.
#   ./scripts/retro-validate.sh pass <file>
STACK_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
exec "$STACK_ROOT/node_modules/.bin/tsx" "$STACK_ROOT/packages/core/scripts/retro-validate.ts" "$@"
