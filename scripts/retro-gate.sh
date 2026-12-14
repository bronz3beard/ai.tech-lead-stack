#!/bin/bash
# Runs the retro gate (packages/core/scripts/retro-gate.ts) with the stack's own
# tsx, keeping the caller's working directory and terminal (stdio is inherited).
#   ./scripts/retro-gate.sh <proposals.json>
STACK_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
exec "$STACK_ROOT/node_modules/.bin/tsx" "$STACK_ROOT/packages/core/scripts/retro-gate.ts" "$@"
