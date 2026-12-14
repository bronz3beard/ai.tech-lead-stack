#!/usr/bin/env bash
# Validates audit findings.json files against the shared schema
# (packages/core/src/lib/findings/audit-finding-schema.ts). Keeps the caller's
# working directory, so paths work from a linked project too.
# Usage: scripts/validate-findings.sh <findings.json> [...]
set -euo pipefail
STACK_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
exec "$STACK_ROOT/node_modules/.bin/tsx" \
  "$STACK_ROOT/packages/core/scripts/validate-findings.ts" "$@"
