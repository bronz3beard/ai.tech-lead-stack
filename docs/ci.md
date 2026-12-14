# 🧪 CI/CD

[← Back to the README](../README.md)

This repository uses **GitHub Actions** to validate:

1. **Skill Integrity**: Ensures all `.md` files in `.ai/skills/` have valid YAML
   frontmatter that matches the skill contract
   (`packages/core/src/lib/skills/frontmatter-schema.ts`). Every skill must
   declare `minModelClass`, and an unknown key fails, so client-specific fields
   such as `model`, `tools` or `effort` cannot tie a skill to one client.
2. **Markdown Linting**: Prevents malformed instructions that could confuse
   agents.
3. **Script Permissions**: Ensures all tools in `scripts/` remain executable.
4. **Pull Request Description**: Fails a pull request whose `## Merging` section
   does not state the merge order and the conflicts, or that names no issue: a
   closing keyword such as `Closes #12`, or a `## Related issues` item with an
   issue or `none` (`.github/workflows/pr-description.yml`,
   `scripts/check-pr-merging.mjs`). Dependabot's pull requests and the release
   pull request are let through, known by their author. The check runs the
   script from `main`, not from the pull request, so a pull request cannot
   change the check it must pass.

## Pro-Tip: The "Profile Locked" Error

If you get an error that the browser profile is "already in use," close your
active Chrome window or create a dedicated Profile for the Agent and update your
`.env` accordingly.

```bash

tech-lead-stack/
├── .ai/
│   ├── agents.md
│   └── skills/
│       ├── agent-optimizer.md
│       ├── code-review-checklist.md
│       ├── mission-architect.md
│       ├── planning-expert.md
│       ├── regression-bug-fix.md
│       ├── verification-auditor.md (Internal)
│       └── visual-verifier.md
├── .github/
│   └── workflows/
│       └── agent-ci.yml
├── scripts/
│   ├── autoeval-check.js
│   ├── cleanup.sh
│   ├── gh-pr-create.sh
│   └── upload-evidence.py
├── templates/
│   └── PULL_REQUEST_TEMPLATE.md
├── .env
├── .env.example
├── .gitignore
├── ONBOARDING.md
├── install.sh
├── package.json
├── README.md
└── requirements.txt

```
