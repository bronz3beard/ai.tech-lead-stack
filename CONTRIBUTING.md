# Contributing

Thanks for helping improve the Tech-Lead Stack. This page explains how to report
problems and how a change gets from your machine into `main`.

## Reporting a bug

1. Search
   [existing issues](https://github.com/bronz3beard/ai.tech-lead-stack/issues)
   first. If one matches, add your details there instead of opening a new one.
2. [Open a bug report](https://github.com/bronz3beard/ai.tech-lead-stack/issues/new?template=bug_report.md)
   and fill in every section of the template.
3. Include:
   - the version you are on (release tag, or the commit hash if you run from a
     clone),
   - the exact steps that trigger the problem,
   - what you expected and what happened instead, with any error output,
   - your OS, editor or agent, and the model you used.

Security problems are different: **do not open a public issue.** Follow
[SECURITY.md](SECURITY.md) instead.

For questions, use
[Discussions](https://github.com/bronz3beard/ai.tech-lead-stack/discussions).

## Making a change

### Before you start

For anything larger than a small fix, open an issue or discussion first so we
can agree on the approach before you spend time on it.

You need Node.js 26 or later and pnpm (the version is pinned in `package.json`).
Then:

```bash
pnpm install
```

### The workflow

This project uses trunk-based development: short-lived branches off `main`,
merged back through a pull request. The details are in
[BRANCH_MANAGEMENT.md](BRANCH_MANAGEMENT.md).

1. Fork the repository and create a branch from the latest `main`.
2. Keep the change small and focused on one thing.
3. Add or update tests for any behaviour you add or change. New functionality
   without tests will not be merged.
4. Run the checks below and make sure they all pass.
5. Open a pull request against `main` and fill in the
   [pull request template](.github/pull_request_template.md), including the
   output of the checks, the `## Related issues` section (`Closes #12`,
   `Part of #12` or `none`) and the `## Merging` section: in which order to
   merge your pull request relative to the open ones, and how to resolve each
   conflict it can have. A check fails the pull request while one of these lines
   is empty, and runs again when you edit the description.
6. CI must pass and the change must be approved by a code owner. Pull requests
   are squash-merged, so your PR title becomes the commit message on `main`.

### Checks to run before opening a pull request

```bash
npm run check-types && npm test && npm run validate:skills
npm run format:check && npm run lint
```

### Coding standards

- TypeScript is strict. Avoid `any`; if you must use it, add a comment
  explaining why.
- Validate external input and API payloads with Zod.
- Formatting is enforced by Prettier, and linting by markdownlint. The
  pre-commit hook runs them on the skill, hook, `docs/` and `scripts/` files you
  change, except in `.ai/pm-skills/` and `.ai/hr-skills/`. It does not format
  [`packages/core/src/`](packages/core/src): run `npm run format` for that.
- Changes to skill files (`.ai/skills/*.md`, `.ai/pm-skills/*.md`,
  `.ai/hr-skills/*.md`) must pass `npm run validate:skills`. The pre-commit hook
  runs the same check on the skill files you change, in all three folders.
- Every skill file starts with three `# tls-guard:` lines inside its
  frontmatter. They tell an agent that opened the file to stop and load the
  skill with `get_skills`, so every use goes through the server and is counted.
  You do not write them: `npm run generate:registry` adds them, and
  `npm run generate:registry -- --check` fails when one is missing or edited.
  The server strips them from everything it serves. Editing a skill file is fine
  when changing the skill is your task; leave the guard lines as they are.
- A skill's frontmatter may name who it is for and which install group it
  belongs to: `audience` (a list from `developer`, `pm`, `designer`, `qa`,
  `admin`, `hr`), `category` (its menu heading) and `pack` (`developer`,
  `design`, `pm` or `hr`; left out, it follows the skill's folder).
- A skill's `summary:` is the one line the `/` menu shows after its category.
  The two together (`<category> · <summary>`) are at most 80 characters. Its
  `description:` is the long text for `list_skills` and the docs. Every skill
  the menu shows (public, or named by a launcher) needs a summary;
  `npm run generate:registry` refuses one without.

### Add-ons for one vendor's apps

Anything that works in one vendor's app only lives in
[`integrations/`](integrations), in a folder named after the vendor, and is not
part of the npm package. If you add, rename or remove a recruiting, product or
design skill, run `node integrations/claude/scripts/generate-plugin.mjs` and
commit the result: a test fails while
[the Claude plugin](integrations/claude/README.md) is out of date.

## Docs

- When a doc names a file of this repository, link it the first time each `##`
  section names it: write the path as code, inside a relative link, as in
  [`docs/ci.md`](docs/ci.md). After that, plain code is fine. CI checks this and
  that every relative link leads to a file
  ([`scripts/__tests__/docs-links.test.mjs`](scripts/__tests__/docs-links.test.mjs)).
- Update the docs, the diagrams and the [AI setup prompt](docs/agent-setup.md)
  in the same pull request as the code they describe. The prompt covers both
  installs, npm and clone.

## Releases

Maintainers publish a release by merging the release pull request that
release-please keeps open. The steps are in
[docs/releasing.md](docs/releasing.md).

## Licence

By contributing, you agree that your contributions are licensed under the
project's [MIT License](LICENSE).
