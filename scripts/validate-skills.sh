#!/bin/bash
# -----------------------------------------------------------------------------
# Script: validate-skills.sh
# Description: Validates AI Skill files (.md) against the frontmatter contract
#              (packages/core/src/lib/skills/frontmatter-schema.ts, the one
#              schema for skills), then checks that the generated
#              skill registry is in sync with the skill files.
#
# Usage:
#   ./scripts/validate-skills.sh [file1.md file2.md ...]
#
# Defaults:
#   If no files are provided, it validates all files in '.ai/skills/*.md',
#   '.ai/pm-skills/*.md' and '.ai/hr-skills/*.md'.
# -----------------------------------------------------------------------------

# Argument handling: Support specific files (e.g., from lint-staged) or default to all skills
if [ $# -eq 0 ]; then
  files=(.ai/skills/*.md .ai/pm-skills/*.md .ai/hr-skills/*.md)
else
  files=("$@")
fi

# Skip paths that don't exist (handles a literal glob when the directory is empty)
existing=()
for file in "${files[@]}"; do
  [[ -f "$file" ]] && existing+=("$file")
done

EXIT_CODE=0

if [ ${#existing[@]} -gt 0 ]; then
  if ! ./node_modules/.bin/tsx packages/core/scripts/validate-skill-frontmatter.ts "${existing[@]}"; then
    EXIT_CODE=1
  fi
fi

echo "🔍 Checking registry drift..."
if ! ./node_modules/.bin/tsx packages/core/scripts/generate-skill-registry.ts --check; then
  echo "::error::Skill registry is out of sync. Please run 'npm run generate:registry'"
  echo "Error: Skill registry drift detected."
  EXIT_CODE=1
fi

if [ $EXIT_CODE -ne 0 ]; then
  echo "❌ Skill validation failed."
  exit 1
fi

echo "✅ All skills validated successfully."
