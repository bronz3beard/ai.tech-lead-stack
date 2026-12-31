# Workflow Catalogue

[← Back to the README](../README.md)

There are 60 workflows available across four [packs](packs.md). An install gives
you the Developer pack; `--design`, `--pm` and `--hr` (on `init` or
[`install.sh`](../install.sh)) add the design, product manager and recruiting
workflows. Continue gets the prompts of your packs too, from `init` and from
`install.sh`.

Each workflow file (a launcher) is a short stub that `npm run generate:registry`
writes: it tells the agent to load the skill with the `get_skills` tool and
follow it, and to stop if that tool is not connected. The steps live in the
skill, so every editor runs the same text. Change a launcher's name or
description in its frontmatter; the generator rewrites the rest, and
`npm run generate:registry -- --check` fails on a launcher edited by hand.

## Engineering (`.agents/workflows/`)

`design-system-review`, `style-logic-exporter` and `ui-spec-generator` come with
the Design pack; the others are the Developer pack.

| Workflow                                | Description                                                                                 |
| :-------------------------------------- | :------------------------------------------------------------------------------------------ |
| **accessibility-audit**                 | Specialized audit for Web Accessibility (A11y).                                             |
| **ai-impact-baseline**                  | Compare engineering metrics before and after AI entered the codebase, visually.             |
| **aristotle**                           | Think a problem through with questions before any code is written.                          |
| **ask**                                 | A Q&A workflow to chat with the Agent about the codebase.                                   |
| **audit-tech-debt**                     | Technical Debt Audit                                                                        |
| **changelog**                           | Generate Changelog                                                                          |
| **clean-code-audit**                    | Clean Code Audit                                                                            |
| **code-review**                         | Pre-PR Quality Gatekeeper Code Review                                                       |
| **design-requirements-to-architecture** | Feature Design Assistant                                                                    |
| **design-system-review**                | AI-augmented design review with a 2-iteration guard.                                        |
| **dev-team**                            | The flagship orchestration workflow for an agentic dev team                                 |
| **dev-team-local**                      | Fully offline, single-lane dev team on a local model. No API keys.                          |
| **dev-team-sub-max**                    | Subscription-tier ($100/mo) dev team, up to 2 lanes, cross-model verify. No API keys.       |
| **dev-team-sub-pro**                    | Subscription-tier ($20/mo) dev pair, 1 lane, no worktrees, cross-model verify. No API keys. |
| **eval-harness**                        | Find missing controls, evals and harnesses around the AI ([guide](eval-harness.md))         |
| **feature-orchestrator**                | Three-Phase Feature Engine (Research -> Plan -> Implement)                                  |
| **handover-prepare**                    | Prepare a handover to another local or cloud agent; sends nothing ([guide](handovers.md))   |
| **handover-resume**                     | Receive a handover, verify it against the repository, then resume                           |
| **init**                                | Master Setup                                                                                |
| **onboard-dev**                         | Codebase Onboarding Intelligence                                                            |
| **plan**                                | Implementation & Bug Planning                                                               |
| **plan-quick**                          | Ultra-lean strategic planning.                                                              |
| **pr-automator**                        | PR Automator (with Mandatory UI Verification & Draft Mode)                                  |
| **project-resume**                      | Restore a project after a new session or model switch, from records not memory              |
| **project-status**                      | Report project status from the continuity record and the real repository (read-only)        |
| **qa-handover**                         | Generate a QA handover + universal smoke-test criteria document and deliver it to ClickUp   |
| **reflexion-loop**                      | ✨ Special feature Requires API keys - run the two-model self-correcting plan loop          |
| **reflexion-loop-local**                | Fully offline plan loop: one local model critiques its own draft, within a budget.          |
| **reflexion-loop-sub-max**              | $100/mo tier plan hardening loop with multi-vendor cross-model verify. No API keys.         |
| **reflexion-loop-sub-pro**              | $20/mo tier loop with a single-pass cross-model plan check. No API keys.                    |
| **regression-bug-fix**                  | Unified Feedback & Regression Fix                                                           |
| **retro**                               | Propose-only retrospective on a finished run; you approve each item ([guide](retro.md))     |
| **roadmap-delivery-forecast**           | A roadmap in, a range of delivery dates out: review document, stories, slices, forecast.    |
| **security-audit**                      | Security Audit                                                                              |
| **show-it**                             | Explain the codebase visually with diagrams, terminal mocks, and static visuals.            |
| **show-it-deep**                        | Interactive, explorable diagrams via archify (installed separately). IDE only.              |
| **solutioning-facilitator**             | Live, multi-role solutioning session on a user story, with a running decision ledger.       |
| **standup-daily-summary**               | Daily Standup Report                                                                        |
| **strategy-target-evaluation**          | Product Strategy Audit                                                                      |
| **style-logic-exporter**                | Export Tailwind v3.4 design tokens to Figma                                                 |
| **ui-spec-generator**                   | AI-Powered UI Spec Generator                                                                |
| **verify-changes**                      | Visual Smoke Test                                                                           |
| **vertical-slice**                      | Decompose user stories into one checked slice-set of vertical slices                        |
| **weekly-leadership-report**            | Weekly Leadership Status Report (Team-Wide)                                                 |

### The chain from story to build

Story, slicing, planning and build form one chain. Each step hands the next one
a typed artefact, and the generated skill graph (`.ai/skills.graph.json`)
records who emits and who consumes each type. The story step is the workflow
`solutioning-facilitator`; the diagram names the workflow for every other step.

```mermaid
flowchart LR
  story["story (spec)<br/>solutioning-facilitator"]
  slices["slice-set<br/>vertical-slice"]
  plan["plan<br/>plan, plan-quick"]
  build["build (diff)<br/>dev-team tiers, regression-bug-fix"]
  loops["reflexion-loop tiers<br/>harden a plan"]
  story --> slices --> plan --> build
  story -. "small or already sliced" .-> plan
  story -.-> loops
  slices -.-> loops
  loops -. "plan.md, forward only" .-> build
  build -. "discoveries.md" .-> plan
  plan -. "accepted record" .-> slices
  slices -. "business rule" .-> story
```

| Artefact         | Emitted by                                          | Consumed by                              | Checked by                                                    |
| :--------------- | :-------------------------------------------------- | :--------------------------------------- | :------------------------------------------------------------ |
| story, `spec`    | `solutioning-facilitator`                           | the slicer, both planners, the loops     | `check-story`, run by the facilitator and again by the slicer |
| `slice-set`      | `vertical-slice-decomposer`                         | both planners, the loops                 | `check-slice` ([format](skills.md))                           |
| `plan`           | both planners, the `reflexion-loop` tiers           | the dev-team tiers, `regression-bug-fix` | the plan contract (four headings, test first)                 |
| `diff`           | the dev-team tiers, `regression-bug-fix`            | the review skills                        | the project's own tests                                       |
| discovery record | the build step, in `discoveries.md` beside the plan | the plan, the slice-set, the story       | `check-discoveries` ([format](skills.md))                     |

- With the optional PM pack, `pm-story-augmenter` also emits a story in the same
  template and runs the same check on it.
- `roadmap-delivery-forecast` also emits stories (`spec`) and slice-sets, with
  the same checks, and its forecast as `evidence`. `ui-spec-generator` (Design
  pack) emits a UI spec under the same type, `spec`; it is not a story.
- `clean-code` reads a plan and emits a `diff` too. The handover and
  project-status skills read the plan, and `handover-prepare` the `diff`, to
  record where the work stands.
- A slice-set is tracker-neutral. Putting slices into a tracker is an optional
  step after the check: see [the ClickUp adapter](adapters/clickup.md).
- A plan has the same four headings whichever skill wrote it, so a loop can
  harden a planner's plan and a dev-team tier can build a loop's plan.
- A loop hands `plan.md` forward to the build step. It never hands a plan back
  to the slicer.

## Product Management (`.agents/pm-workflows/`)

| Workflow                    | Description                                                  |
| :-------------------------- | :----------------------------------------------------------- |
| **pm-action-item-mapper**   | Maps meeting notes into actionable items.                    |
| **pm-backlog-auditor**      | Audits backlog for stale or blocked tickets.                 |
| **pm-context-summarizer**   | Summarizes project context for stakeholders.                 |
| **pm-effort-estimator**     | Estimates developer effort for new features.                 |
| **pm-newsletter-generator** | Generates an internal product update newsletter.             |
| **pm-progress-translator**  | Translates dev progress to business value.                   |
| **pm-risk-detector**        | Identifies potential risks in the roadmap.                   |
| **pm-story-augmenter**      | Writes an augmented story in the story template, checked.    |
| **pm-task-specifier**       | Creates detailed technical specifications from requirements. |

## Human Resources (`.agents/hr-workflows/`)

Most chats have no Ashby or LinkedIn tool. The recruiting skills then say so,
ask you to paste what they need, and give you text to copy. They do not report a
job as posted or a message as sent.

| Workflow                       | Description                                       |
| :----------------------------- | :------------------------------------------------ |
| **hr-ad-distributor**          | Distributes job ads across channels.              |
| **hr-candidate-sourcer**       | Sources candidates based on job requirements.     |
| **hr-endorsement-synthesizer** | Synthesizes feedback into candidate endorsements. |
| **hr-intake-specifier**        | Gathers hiring manager requirements.              |
| **hr-interview-auditor**       | Audits interview feedback for consistency.        |
| **hr-jd-drafter**              | Drafts comprehensive job descriptions.            |
| **hr-pipeline-translator**     | Translates pipeline metrics into hiring reports.  |
