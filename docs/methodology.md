# 🧠 The Methodology: Four Pillars

[← Back to the README](../README.md)

The "Tech-Lead Stack" is built upon four foundational pillars of modern
engineering excellence:

1.  **G-Stack (Modularity & Diagnosis-First)**: Inspired by the
    [garrytan/gstack](https://github.com/garrytan/gstack) philosophy, this
    pillar mandates **Diagnosis before Advice**. Agents must understand the
    project's language, framework, and constraints before proposing a single
    line of code. The 28 skills that identify the stack take it from the MCP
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

The 28 skills that identify the stack (23 with a Tech-Stack Discovery step, and
`dev-team-orchestrator`, `dev-team-sub-max`, `feature-orchestrator`,
`planning-expert` and `planning-expert-quick` in their own Phase 0) call the MCP
`discover_stack` tool once and use its result. It lists the languages, file
counts and manifests of a folder from file names alone, against one fixed table
in [`packages/core/src/lib/stack/`](../packages/core/src/lib/stack);
`reflexion-loop` and `eval-harness` use the same table. These skills never infer
the stack by reading files, and stop if the tool is missing.

It is an MCP tool, not a script or a skill-local rule, because:

- the skills reach linked projects only through the MCP server;
- the published npm package (`npx tech-lead-stack`) has only
  [six of the stack's tools](switch-to-npm.md#run-stack-tools-from-a-clone), put
  there by [`scripts/stage-npm-package.mjs`](../scripts/stage-npm-package.mjs):
  five are copied scripts, and `eval-harness` is a built program. A project
  calls them through `./.ai/rtk-run`, which not every project has;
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

Skills are classified along **kind**, **domain**, and **ownership** axes. An
orchestrator skill names the phases it covers in `spans`. Handoffs between
skills are typed: a skill's `consumes` and `emits` properties name the artefact
types it reads and writes, such as `spec` (the story), `slice-set`, `plan` and
`diff`. **The files are the record**: the story, the slice-set, the plan, and
`discoveries.md` beside the plan, where the build writes down what the plan did
not know. A discovery flows back to the plan, to the slice-set and, for a
business rule, to the story. A Knowledge Item is an optional, machine-local
mirror of such a file when the MCP server is connected; no step depends on one.
The MCP server uses `plan_pipeline` and a graph-aware `get_skills` tool (which
injects requires/suggests footers) to show this graph. The compiled
`skills.graph.json` acts as the source of truth for these relationships; any
undocumented drift is blocked in CI by the drift gate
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

The MCP server can send usage events to a metrics server you name. It sends
nothing unless `TECH_LEAD_STACK_URL` and `TECH_LEAD_API_KEY` are both set. The
metrics server stores the events and decides who sent each one; the toolbox
never reads or writes a database. How to turn it on, what an event holds and how
a skill you started is told apart from one an agent loaded:
[Usage metrics](usage-metrics.md#level-2-a-metrics-server).

Each event has a `kind`:

| kind               | Recorded by                                       |
| ------------------ | ------------------------------------------------- |
| `skill_invocation` | A skill picked as an MCP prompt, and `get_skills` |
| `llm_generation`   | Reflexion phases that report token usage          |
| `tool_call`        | `plan_pipeline` and `record_inquiry_outcome`      |
| `loop_step`        | Reflexion phase markers without token usage       |

The MCP server never sees your agent's own model calls (they run on the agent's
subscription), so most events measure adoption and workflow, not spend. Their
`promptTokens` is the estimated size of the skill text the agent will read. Only
`llm_generation` events carry the token counts of a model call.

Events are grouped into sessions by `sessionId`: a reflexion run id, or an MCP
session that the agent may supply and that otherwise rotates after 30 minutes
idle.

## ✨ Special Feature: The Reflexion Loop

The Reflexion Loop is a self-correcting plan loop that leverages Gemini as the
creator to draft an implementation plan, and Claude as the critic to grade it
against the Four Pillars and provide fixes.

Run it in your IDE with `./.ai/rtk-run run reflexion-loop` (it needs a clone of
the toolbox, and an agent that has called `verify_mission_alignment` in that
project), or have your agent call the MCP server tool `reflexion_loop`. The
agent can then change code from the reviewed plan. Runs started through the MCP
tool send usage events (when `TECH_LEAD_STACK_URL` and `TECH_LEAD_API_KEY` are
set). A resumed run's events carry the project the run started with, kept in the
run's state file.
