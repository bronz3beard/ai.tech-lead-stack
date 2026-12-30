# Team Onboarding Guide: The Lead Stack 🤖

<!-- ECOSYSTEM-LINK:START -->

> [!NOTE] **Running behind an MCP gateway.** An MCP gateway (a proxy between
> your editor and this stack's MCP server, for example one that answers easy
> prompts with a small local model) can condense tool and skill payloads before
> they reach your editor's context window. See
> [the gateway guide](docs/mcp-proxy-setup.md) to set one up.

<!-- ECOSYSTEM-LINK:END -->

Welcome to our automated engineering workflows! This guide will help you set up
and use the custom agent skills we've developed.

The "Lead Stack" is a set of modular **agent skills** designed to enhance your
day-to-day processes, automate repetitive tasks, and uplevel overall engineering
quality. These skills are built to be **Tech-Stack Agnostic** and
**Agent-Agnostic**, meaning they adapt to your project's specific language (C#,
Python, JS, etc.) and work with various large language model agents.

## 🧠 The Methodology: Four Pillars

The "Lead Stack" is built upon four foundational pillars of modern engineering
excellence:

1.  **G-Stack (Modularity & Diagnosis-First)**: Inspired by the
    [garrytan/gstack](https://github.com/garrytan/gstack) philosophy, this
    pillar mandates **Diagnosis before Advice**. Skills that depend on your stack begin with **Phase 0: Tech-Stack Discovery**. Agents must understand the project's language,
    framework, and constraints before proposing a single line of code.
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
    - **Process over Prose**: Skills are structured workflows (not vague advice)
      with specific verification gates.
    - **Anti-Rationalization**: It uses documented rebuttals to combat common AI
      excuses (e.g., "I'll add tests later" or "The fix seems right").
    - **Verification is Non-Negotiable**: Every task must end with hard evidence
      (tests, logs, or screenshots). "Seems right" is never an acceptable exit
      criterion.
4.  **Modern Web Guidance**: Based on
    [GoogleChrome/modern-web-guidance-src](https://github.com/GoogleChrome/modern-web-guidance-src),
    this pillar helps coding agents build better web applications using modern,
    high-performance, accessible, and secure APIs instead of legacy workarounds.

---

## 🚀 Setup & Prerequisites

Before you can use these skills, ensure your development environment is
prepared.

### 1. Configure Your Agent

You'll need access to a reasoning-capable agent or AI IDE. Follow the specific
setup instructions for your chosen tool.

### 2. Install Skill Files

The skill files define the automated workflows. For project-specific skills, you
should have an `.ai/skills/` directory in your project root.

#### Cursor

If you use **Cursor**, run the stack installer with **`--ide cursor`** so skills
are registered **globally** under `~/.cursor/skills/`. Your app repository does
not get a `.cursor/` folder. Example:

```bash
/path/to/tech-lead-stack/install.sh --link . --ide cursor
```

The installer also merges the MCP server, named **`tls`**, into
**`~/.cursor/mcp.json`**.

#### Claude Code

If you use **Claude Code**, copy and run this from the root of the project you
want to work in. Replace the path with wherever you cloned `tech-lead-stack`:

```bash
# From your project directory
git clone https://github.com/bronz3beard/ai.tech-lead-stack.git ~/tech-lead-stack
~/tech-lead-stack/install.sh --link . --ide claude-code
```

Already cloned it? Then just:

```bash
~/tech-lead-stack/install.sh --link . --ide claude-code
```

That registers the MCP server as `tls` at user scope in `~/.claude.json`, or as
a `tls` entry beside a gateway, and adds the read guard to Claude Code's
settings. The server itself serves one slash command per skill, so there are no
command files, a command you pick is recorded as started by you, and new skills
appear after a `git pull` without re-running it. It also links your app
repository to the clone (`--ide-only`, below, leaves the repository alone).

Reload Claude Code and type `/tls:` to see them: they show as
`/tls:<name> (MCP)`. See
[docs/editors/claude-code.md](docs/editors/claude-code.md#slash-commands-from-the-server-mcp-prompts).

**Already linked this project?** You do not need to re-link it. The Claude Code
surface is entirely global, so a single run from any directory enables it
everywhere. Add `--ide-only` to skip project linking, dependency installs, and
the GitHub CLI auth check:

```bash
/path/to/tech-lead-stack/install.sh --link . --ide claude-code --ide-only
```

Running the stack behind a gateway? Add the entry that
`tech-lead-stack mcp-entry` prints to your gateway, then run
`tech-lead-stack init --behind-gateway`: it never edits the gateway, and adds a
slash-commands entry if the gateway does not pass MCP prompts. See
[Use the toolbox behind a gateway](docs/mcp-proxy-setup.md), and the
[Claude Code Setup](docs/editors/claude-code.md#claude-code-setup) section for
the full reference, including exactly which files are written outside your
project.

#### Cline

Cline is MCP-only, so there is no command picker. Register the server and ask
the agent for `get_skills`:

```bash
/path/to/tech-lead-stack/install.sh --link . --ide cline
```

Writes to Cline's settings in VS Code's global storage. Also covers Code -
Insiders, VSCodium and Cursor if Cline is installed there.

#### Gemini CLI & Gemini Desktop

Both share one config file, so one install covers them:

```bash
/path/to/tech-lead-stack/install.sh --link . --ide gemini
```

Merges into `~/.gemini/settings.json` and leaves your auth block alone. Also
MCP-only. Note that Antigravity is a different product and still needs manual
registration through Agent Manager.

#### Installing without touching your project

Every editor setup above is global. If you only want the skills in your editor
and no files written into the repository, add `--ide-only`:

```bash
/path/to/tech-lead-stack/install.sh --link . --ide <mode> --ide-only
```

This skips the symlinks, the dependency install and the GitHub CLI auth check.
It is also the fast way to add a second editor to a project you linked earlier.

#### Uninstalling

```bash
lead-clean                    # unlink this project; editor setup untouched
lead-clean --global           # unlink this project, preview removing the editor setup
lead-clean --global --apply   # actually remove it, all platforms at once
```

Cleanup is project-only by default because one editor setup serves every project
you have linked. See
[Install, Link & Uninstall](docs/install-and-uninstall.md#install-link--uninstall)
for the full reference.

**Updating an Existing Installation:** If you are pulling new updates for the
`tech-lead-stack`, you don't need to re-run [`install.sh`](install.sh) across
your projects. Just update the MCP server bundle by running the following in the
`tech-lead-stack` root directory:

```bash
pnpm install
pnpm run mcp:build
```

Some of the skills in the toolbox ([all of them](docs/skills.md)):

- **`planning-expert`**
- **`code-review-checklist`**
- **`pr-automator`**
- **`visual-verifier`**
- **`clean-code`**
- **`dev-team-orchestrator`**
- **`security-audit`**

### 3. Setup External Integrations

Our automated workflows integrate with several third-party services. Ensure you
have properly configured access for:

- **GitHub:** Agent needs permissions for PRs and analysis. High-density PRs use
  the `gh` CLI.
- **ClickUp:** The `qa-handover-generator` skill can create its handover document there.

---

## 🛠️ How to Use

Invoke a skill by referring to its name or calling the specific MCP tool.

### Core Workflow Principle: "Diagnosis before Advice"

Skills that depend on your stack begin with a **Phase 0: Tech-Stack Discovery**. The agent calls `discover_stack`, which reads your languages and manifests (`package.json`, `csproj`, etc.) from file names, before providing recommendations.

### Activating a Specific Workflow

Refer to the skill name in your prompt or use the slash menu in supported IDEs.

---

## 🔄 Lifecycle Model & Pipelines

The agent toolbox is organized around a strict **9-Phase Lifecycle** (see
[ADR 0002: 9-Phase Lifecycle Paradigm](docs/decisions/0002-lifecycle-paradigm.md)):

1. **Intent**: Strategic alignment, market analysis, and product requirements.
2. **Specify**: Design system, architecture, and technical specifications.
3. **Plan**: Decomposition, vertical slicing, and execution planning.
4. **Build**: Implementation, refactoring, and feature development.
5. **Review**: Quality assurance, code review, accessibility, and security.
6. **Deploy**: Release notes, changelogs, and environment preparation.
7. **Scale**: Performance budgets, capacity planning, and optimization.
8. **Polish**: Design tokens extraction and final UI refinements.
9. **Maintain**: Technical debt auditing, onboarding, and repo intelligence.

> [!TIP] **The "Nine-in-Metadata" Rule**: A skill's lifecycle phase lives
> strictly in its markdown frontmatter and the compiled `skills.graph.json`,
> never in its directory structure.

### Skill Orchestration & Axes

Skills are classified along **kind**, **domain**, and **ownership** axes:

- **Drive**: Who drives the execution (`human`, `ai`, or `human-ai`).
- **Approve**: Who approves the final output (`human`, `ai`, or `none`).
- Orchestrator skills use `spans` to execute and monitor sub-agents.

### Artifact Contracts & Knowledge Items (KIs)

Each skill declares strictly typed **artifact contracts** (`consumes` and
`emits`), expressed as artifact _types_ (e.g. `intent-brief`, `spec`,
`slice-set`, `plan`, `diff`). An input of the required type can be satisfied two
ways:

1. **From an upstream Knowledge Item (KI)** — a previous phase produced and
   stored it (the chained path), or
2. **Directly from you** — paste a user story (satisfies `spec`) or a technical vertical slice (satisfies `slice-set`) when
   you run a skill on its own.

Input you supply directly is used as it is, so `plan`, the reflexion `loop`, and
`dev-team` can each be run standalone with pasted input. It is also saved as a
KI, but **not as approved**: the call comes from the agent, so the server cannot
tell your text from the agent's own. To approve it, read the item and ask for
`approve_knowledge_item`: your editor asks you, and only your Approve counts. Your approval then holds until the text changes. An approval **hook** stops a build skill while the item `plan` exists and is not approved, in projects that have `.ai/hooks`. Another asks you first: when an agent starts a deploy or scale skill on its own.

### Dynamic Policies & Execution Targets

Operational rules are dynamically injected via `.ai/policies` to ensure that
agent interactions are consistently aligned with the project's methodologies.

Tasks are executed against specific targets depending on capabilities and tier
(see
[ADR 0003: Agent Execution Targets](docs/decisions/0003-execution-targets.md)):

- **`local`**: Offline execution.
- **`sub-pro`**: Baseline subscription ($20/mo).
- **`sub-max`**: Advanced subscription ($100/mo).
- **`byo`**: Bring-Your-Own API keys.

### The `plan_pipeline` Tool

You can use the `plan_pipeline` MCP tool to see which skills fit each phase of a
task. The tool reads the skill graph and lists, in order, the skills of the
intent, specify, plan, build, review and deploy phases, with the artifact type
each phase emits. It leaves out skills that need a bigger model than
`LOCAL_MODEL_CLASS`, when that is set. Only `intent` is required; `targets`
(`local`, `subscription`, `api`) and `domain` narrow the list.

**Example**:

```json
{
  "intent": "We need to build a new authentication flow starting from a basic product requirement.",
  "targets": ["local"]
}
```

The tool returns one line per phase, for example
`Phase specify: [solutioning-facilitator, ui-spec-generator, user-story-template] -> emits [spec]`.
You pick the skill to run from each.

---

## 📝 Workflow 1: Implementation & Bug Planning

### The Goal

Transform a task description into a structured, ecosystem-native plan.

### How to Trigger

- "Create a resolution plan using the `planning-expert` skill."
- "Analyze this ticket description and provide a G-Stack compliant plan."

### What to Expect

The agent identifies the root cause, describes the fix, and identifies
regression risks. All plans include **MinimumCD** automated test strategies.

---

## 🔍 Workflow 2: Pre-PR Quality Gatekeeper

### The Goal

Perform a high-density code review before creating a pull request.

### How to Trigger

- "Review my implementation using the `code-review-checklist` skill."
- "Run code-review-checklist on my current changes."

### What to Expect

The agent analyzes your `git diff` for architectural alignment, scalability, and
ecosystem-specific best practices. It works through a checklist:

- spec and logic
- architecture, safety and naming
- accessibility
- performance
- tests and evidence

When a check fails, fix the issue and run the checklist again.

---

## 📇 Workflow 3: PR Template Automation

### The Goal

Automatically summarize commits into a standardized PR template.

### How to Trigger

- "Draft a PR using the `pr-automator` skill."

### What to Expect

The agent reads your `git log` and maps changes to the appropriate sections in
our PR template, as `add`, `update`, `fix`, `refactor` and `delete` items. It
then creates a draft pull request with the `gh` CLI.

---

## 📸 Workflow 4: Visual Verification & Smoke Testing

### The Goal

Automate visual confirmation on desktop and mobile viewports.

### How to Trigger

- "Run the `visual-verifier` skill on the current feature."

### What to Expect

The agent executes browser capture (via `./.ai/rtk-run run visual-verifier`) and
saves evidence to `.tls/output/visual-verifier/<branch>/` in your project, which
git ignores. In a public repository where agents may push, it publishes them to a `pr/evidence-<project>` branch; otherwise you attach them yourself.

---

## 🛠️ Troubleshooting

- **Error while analyzing directory .agents**: This is expected if the project
  hasn't been initialized. Run `npx -y tech-lead-stack@latest init` in the project, or `install.sh --link .` from a clone.
- **Wrong detected ecosystem**: Ensure your root configuration files are
  accessible in the agent's context.

Happy automating!
