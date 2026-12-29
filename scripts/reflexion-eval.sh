#!/usr/bin/env bash
# Runs the defect library through the critic (see defect-library/README.md).
# Works from any folder: a linked project has no `reflexion:eval` script.
set -euo pipefail
STACK_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
exec "$STACK_ROOT/node_modules/.bin/tsx" \
  "$STACK_ROOT/packages/core/scripts/reflexion-eval.ts" "$@"
