# 🧠 The Methodology: Four Pillars

[← Back to the README](../README.md)

The "Tech-Lead Stack" is built upon four foundational pillars of modern
engineering excellence:

1.  **G-Stack (Modularity & Diagnosis-First)**: Inspired by the
    [garrytan/gstack](https://github.com/garrytan/gstack) philosophy, this
    pillar mandates **Diagnosis before Advice**. Agents must understand the
    project's language, framework, and constraints before proposing a single
    line of code. The 30 skills that identify the stack take it from the MCP
    `discover_stack` tool instead of reading manifests (see below).
2.  **MinimumCD (Atomic Batches & Continuous Verification)**: This pillar
    prioritizes **small, atomic batches of work** (<100 lines per task) and
    continuous automated verification. It is designed to prevent "Big Bang"
    integrations by enforcing
    [vertical slicing](https://beyond.minimumcd.org/docs/) and early detection
    of regression risks.
3.  **Agent Skills (Production-Grade Ethos)**: Based on Addy Osmani's
    [agent-skills](https://github.com/addyosmani/agent-skills), this pillar
    treats AI agents as disciplined senior engineers rather than shortcut-taking
    assistants.
4.  **Modern Web Guidance**: Based on
    [GoogleChrome/modern-web-guidance-src](https://github.com/GoogleChrome/modern-web-guidance-src),
    this pillar helps coding agents build better web applications using modern,
    high-performance, accessible, and secure APIs instead of legacy workarounds.

## Stack discovery

The 30 skills that identify the stack (25 with a Tech-Stack Discovery step, and
`dev-team-orchestrator`, `dev-team-sub-max`, `feature-orchestrator`,
`planning-expert` and `planning-expert-quick` in their own Phase 0) call the MCP
`discover_stack` tool once and use its result. It lists the languages, file
counts and manifests of a folder from file names alone, against one fixed table
in [`packages/core/src/lib/stack/`](../packages/core/src/lib/stack);
`reflexion-loop`, `eval-harness`, the dashboard Reflexion route and the /chat
`discover_stack` tool use the same table. These skills never infer the stack by
reading files, and stop if the tool is missing.

It is an MCP tool, not a script or a skill-local rule, because:

- the skills reach linked projects only through the MCP server;
- the published npm package (`npx tech-lead-stack`) ships only the `dist`, `.ai`
  and `.agents` folders
  ([`scripts/stage-npm-package.mjs`](../scripts/stage-npm-package.mjs)), no
  `scripts/`, so an `rtk` script would break npm installs;
- one interface works across agents and clients;
- the result is deterministic instead of each model's guess.

## Production-Grade Ethos

Our methodology is reinforced by the
[Agent Skills](https://github.com/addyosmani/agent-skills) ethos, ensuring AI
agents default to high-discipline engineering rather than the shortest path:

- **Process over Prose**: Skills are structured workflows (not vague advice)
  with specific verification gates.
- **Anti-Rationalization**: It uses documented rebuttals to combat common AI
  excuses (e.g., "I'll add tests later" or "The fix seems right").
- **Verification is Non-Negotiable**: Every task must end with hard evidence
  (tests, logs, or screenshots). "Seems right" is never an acceptable exit
  criterion.
- **Test First**: The first task of every slice writes the acceptance test from
  the slice's Given-When-Then and runs it. It must fail, and the task states the
  expected failure. Every task after it goes Red → Green → Refactor, and the
  last task of the slice proves the acceptance test and the full suite green.
- **The Test Guards the Requirement**: An acceptance test is never deleted,
  skipped or weakened to make code pass. If what it asserts has to change, the
  requirement has changed, and a human decides.

The two planners, the four plan loops, the four dev-team skills and
`regression-bug-fix` all inject one policy, `.ai/policies/chain-contract.md`, so
the rule has a single source.

> [!NOTE] **G-Stack is a Methodology, not a Stack**: While the name implies a
> specific technology set, the Tech-Lead Stack treats "G-Stack" as an
> engineering philosophy centered on modularity, diagnosis-first planning, and
> robust verification. It is designed to work seamlessly with C#, Python,
> JavaScript, Java, Go, and any other ecosystem.

> [!NOTE] **🧭 The 9-Phase Lifecycle** The orchestrators govern features through
> a strict 9-phase lifecycle (Intent, Specify, Plan, Build, Review, Deploy,
> Scale, Polish, Maintain). Under the "nine-in-metadata" rule, a skill's phase
> lives strictly in its extended markdown frontmatter contract and the compiled
> `skills.graph.json`, never in its directory structure.

## Skill Orchestration & Handoffs

Skills are classified along **kind**, **domain**, and **ownership** axes.
Orchestrator skills use `spans` to run sub-agents. Handoffs between skills are
strictly typed: a skill's `consumes` and `emits` properties name the artefact
types it reads and writes (story, slice-set, plan, diff), so a skill runs only
when its prerequisite artefacts exist. **The files are the record**: the story,
the slice-set, the plan, and `discoveries.md` beside the plan, where the build
writes down what the plan did not know. A discovery flows back to the plan, to
the slice-set and, for a business rule, to the story. A Knowledge Item is an
optional, machine-local mirror of such a file when the MCP server is connected;
no step depends on one. The MCP server uses `plan_pipeline` and a graph-aware
`get_skills` tool (which injects requires/suggests footers) to enforce this
graph. The compiled `skills.graph.json` acts as the source of truth for these
relationships; any undocumented drift is blocked in CI by the drift gate
(`npm run generate:registry -- --check`).

## Policies & CI Hooks Enforcer

Dynamic operational rules are injected via `.ai/policies` (e.g., four-pillars,
user-sovereignty, diagnosis-first). The hooks layer (`.ai/hooks`) enforces
ownership gates at MCP call-time and in CI via a dedicated hooks enforcer.

## Execution Targets

Agent tasks are governed by four distinct execution targets depending on budget
and capability constraints:

- **`local`**: Offline execution using the local model tier.
- **`sub-pro`**: Baseline subscription tier ($20/mo) execution.
- **`sub-max`**: Advanced subscription tier ($100/mo) execution.
- **`byo`**: Bring-Your-Own API key execution for full capabilities.

## Analytics

Every telemetry event ends up in Postgres (`AnalyticsEvent`), the single source
of truth. There is no external tracing backend. The dashboard writes its own
rows directly, with origin `web`, the signed-in user, and a project only when
the user can access it; work with no project counts toward none. Every row's
`domain` comes from the skill's frontmatter on the server. The MCP server sends
its rows to the dashboard's `POST /api/events` with an agent token, and the
dashboard stamps the user, the actor (`AGENT`), the origin (`mcp`), the project
(only one the user can access), the MCP method and who started the work
(`invokedBy`: `user` for a skill picked as an MCP prompt, `agent` for a tool
call, `unverified` for a launcher's claim). See
[Usage events sent by agents](web-app.md#usage-events-sent-by-agents). Each row
has a `kind`:

| kind               | Recorded by                                                               | Carries cost? |
| ------------------ | ------------------------------------------------------------------------- | ------------- |
| `skill_invocation` | MCP prompts and `get_skills`, chat workflow/skill loads                   | No            |
| `llm_generation`   | Web chat answers, reflexion phases with usage                             | Yes (`web`)   |
| `tool_call`        | Skill-editor chat tools, MCP `plan_pipeline` and `record_inquiry_outcome` | No            |
| `loop_step`        | Reflexion phase markers without usage                                     | No            |

The MCP server never sees the LLM call (it runs on the agent's own
subscription), so MCP rows measure adoption and workflow, not spend. Their
`promptTokens` is the size of the skill text the agent will read. Only
`llm_generation` rows carry a `totalCost`, priced from
[`packages/core/src/lib/ai/reflexion/pricing.ts`](../packages/core/src/lib/ai/reflexion/pricing.ts);
`costIsEstimate` is `false` when the usage came from a provider response. Spend
counts only the rows with origin `web`, which the dashboard priced from the
provider's own token counts. An editor's reflexion loop reports its LLM calls
through the MCP server (origin `mcp`); nobody can check those token counts, so
they are shown apart as "reported by agents, not verified" and never added to
spend.

Rows are grouped into sessions by `sessionId` (chat id, reflexion run id, or an
MCP session that the agent may supply and that otherwise rotates after 30
minutes idle). Rows written under Jest are tagged `environment = 'test'` and are
excluded from the dashboards.

The public home page shows adoption only (no spend). Spend, per-provider and
per-project breakdowns are on `/me`, behind sign-in, scoped to the projects you
can access. Each card states its source and period, and counts every event in
that period in the database, not a sample of loaded rows.

Every card counts only rows the server stamped (`origin` is `web` or `mcp`).
Rows an older client wrote straight to the database chose their own actor, user
and project, so they are counted in a note beside the cards and in no number. A
card whose query fails shows the failure, never zero.

Every view counts only events in a project. An event with no project (it named
none, or named one its user cannot access) never adds to a project's numbers:
`/me` says how many there are and what they cost, and lists them in their own
view, grouped by the claimed project name, origin and domain. Both pages filter
by who ran the work (`actorType`), where it came from (`origin`), who started it
(`invokedBy`), domain and skill; each filter selects on a column the server
stamped. One rule classifies the actor everywhere: `HUMAN` is a person, `AGENT`
an agent, and anything else is "not recorded". The headline share is "Started by
a Person": skill loads a person started (slash command or web) ÷ (person +
agent), from `invokedBy`; unverified starts and rows with no record are left out
of it and counted beside it, never guessed from metadata. See
[Reading the usage dashboard](web-app.md#reading-the-usage-dashboard).

Agentic Health on `/me` follows the same dates and project. Its rates read only
the rows the reflexion engine wrote (`skillName: reflexion-loop`): the Evaluator
Rejection Rate counts its `scored` verdicts, and Human Touchpoints per Run
divides its `interview` steps by the distinct run ids on those rows, so a run id
an agent passes to `get_skills` is never counted as a run. Its runs table reads
`ReflexionRun`, scoped by the project the web run started in.

### Beta: task outcomes with AI vs without

When one project is selected, `/me` compares merged pull requests that were
AI-assisted with those that were not. A merged PR is the unit of work. The
project must be linked to a GitHub repository, you must be signed in with
GitHub, and the site must run with `LAB=on`: only then does sign-in ask for
access to your repositories; the data is read-only and cached for 15 minutes.

A PR is **AI-assisted** if any of these hold: TLS recorded a skill load or LLM
call on its branch or PR number (an MCP event's branch comes from the folder the
editor names or, for now, the folder the server started in; see
[Usage events sent by agents](web-app.md#usage-events-sent-by-agents)); a commit
has a `Co-Authored-By:` trailer naming an AI tool; its description has an AI
"Generated with" marker; or an AI coding agent (for example Jules) opened it.
Dependency and release bots, and revert PRs, are excluded from both groups.

| Metric                 | Definition                                                     |
| ---------------------- | -------------------------------------------------------------- |
| Cycle time             | First commit → merge (DORA lead-time proxy), median and p75    |
| Coding / pickup/review | First commit → opened / opened → first review / review → merge |
| PR size                | Lines added + deleted, median                                  |
| Revert rate            | Share later reverted by a `Revert "<title>"` PR in the window  |
| Throughput             | Merged PRs per week                                            |

Groups are compared on medians, because cycle times are heavily skewed. No
difference is shown until each group has at least 5 PRs. Because AI-assisted PRs
are often smaller, the panel also reports a **size-adjusted** cycle-time
difference: medians are compared within size buckets (XS < 50, S < 200, M < 500,
L ≥ 500 changed lines), using only buckets with 3+ PRs in both groups, weighted
by PR count. People choose when to use AI, so every difference is a correlation,
not proof that AI caused it.

## ✨ Special Feature: The Reflexion Loop

The Reflexion Loop is a self-correcting plan loop that leverages Gemini as the
creator to draft an implementation plan, and Claude as the critic to grade it
against the Four Pillars and provide fixes.

This feature is exposed via two distinct surfaces:

- **Web & Chat (Read-Only Path)**: Accessible via `/reflexion`. It operates in
  an advisory role, generating a plan and an IDE prompt but never modifying the
  codebase directly.
- **MCP Tool & `/reflexion-loop` Workflow (Developer Path)**: Executed in the
  IDE using `rtk run reflexion-loop` or the MCP server tool `reflexion_loop`. It
  allows the calling agent to change code and sends usage events to the
  dashboard's events API (when `TECH_LEAD_STACK_URL` and `TECH_LEAD_API_KEY` are
  set). A resumed run's events carry the project the run started with, kept in
  `ReflexionRun.projectId` on the web and in the run's state file in the IDE.
