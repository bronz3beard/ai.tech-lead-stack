# The Lead Stack: Agent-Agnostic Workflows

### `intent-brief → spec → plan → diff → review-report → release`

[![CI](https://github.com/bronz3beard/ai.tech-lead-stack/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/bronz3beard/ai.tech-lead-stack/actions/workflows/ci.yml)
[![CodeQL](https://github.com/bronz3beard/ai.tech-lead-stack/actions/workflows/codeql.yml/badge.svg)](https://github.com/bronz3beard/ai.tech-lead-stack/actions/workflows/codeql.yml)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/bronz3beard/ai.tech-lead-stack/badge)](https://scorecard.dev/viewer/?uri=github.com/bronz3beard/ai.tech-lead-stack)
[![OpenSSF Best Practices](https://www.bestpractices.dev/projects/14956/badge)](https://www.bestpractices.dev/projects/14956)
[![OpenSSF Baseline](https://www.bestpractices.dev/projects/14956/baseline)](https://www.bestpractices.dev/projects/14956)
[![License: MIT](https://img.shields.io/github/license/bronz3beard/ai.tech-lead-stack)](LICENSE)
[![Node](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Fbronz3beard%2Fai.tech-lead-stack%2Fmain%2Fpackage.json&query=%24.engines.node&label=node&logo=nodedotjs&logoColor=white&color=339933)](package.json)
[![npm](https://img.shields.io/npm/v/tech-lead-stack)](https://www.npmjs.com/package/tech-lead-stack)
[![npm downloads](https://img.shields.io/npm/dm/tech-lead-stack)](https://www.npmjs.com/package/tech-lead-stack)
[![Minified size (gzip)](https://img.shields.io/bundlephobia/minzip/tech-lead-stack)](https://bundlephobia.com/package/tech-lead-stack)
[![Agent surfaces](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2Fbronz3beard%2Fai.tech-lead-stack%2Fmain%2F.github%2Fbadges%2Fagent-surfaces.json)](docs/skills.md)
[![MCP server](https://img.shields.io/badge/MCP-server-8A2BE2)](docs/running-the-mcp-server.md)
[![AI setup prompt](https://img.shields.io/badge/AI%20setup-prompt-blueviolet)](docs/agent-setup.md)
[![Editors](https://img.shields.io/badge/editors-Claude%20Code%20%7C%20Cursor%20%7C%20Antigravity%20%7C%20Cline%20%7C%20Continue%20%7C%20Gemini-blue)](#supported-editors--agents)
[![Last commit](https://img.shields.io/github/last-commit/bronz3beard/ai.tech-lead-stack)](https://github.com/bronz3beard/ai.tech-lead-stack/commits/main)
[![Discussions](https://img.shields.io/github/discussions/bronz3beard/ai.tech-lead-stack)](https://github.com/bronz3beard/ai.tech-lead-stack/discussions)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](CONTRIBUTING.md)

A high-performance repository of "Skills" and RTK-powered tools designed for
Tech Leads. These workflows are **Agent-Agnostic**, allowing any LLM agent
(Gemini, Claude, GPT) to assist with implementation planning, code review, and
automated testing.

> **Setting this up with an AI assistant?** There's a prompt written for that:
> [Set this up with an AI assistant](#set-this-up-with-an-ai-assistant). It
> checks your computer, asks what you want help with, sets everything up, and
> answers your questions afterwards.

## Not a developer? Start here

With the Claude Desktop app on a Mac or Windows computer, you download one file,
double-click it and tick the skills you want: recruiting, product or design. No
terminal and nothing else to install.
**[Easy setup, no terminal](docs/easy-setup.md)**

The rest of this page is for developers.

## What's in this repository

This repository holds the toolbox, and only the toolbox:

- **The skills:** written instructions that show your AI assistant how to do a
  job well, such as planning a feature, reviewing code or preparing a release.
  There are sets for developers, designers, product managers and HR.
- **The server your editor talks to:** a small program on your computer that
  hands the right skill to your assistant when you or it asks for one.
- **The installer:** connects your editors to that server, checks that
  everything works, and removes it all again if you want.
- **The docs:** setup guides, a list of every skill, and how it all works.
- **The tests:** checks that run on every change, so an update does not break
  your setup.

There is no website, no database and no account to create here. If you want to
see how often you use each skill, the toolbox can keep a log on your computer or
send a record of each use to a server you choose. Both are off until you turn
them on: see [Usage metrics](docs/usage-metrics.md).

## Contents

- [What's in this repository](#whats-in-this-repository)
- [How it fits together](#how-it-fits-together)
- [Commands Quick Reference](#commands-quick-reference)
- [Which tier am I on?](#which-tier-am-i-on)
- [Requirements](#requirements)
- [Set this up with an AI assistant](#set-this-up-with-an-ai-assistant)
- [🚀 Quick Start](#-quick-start)
- [Supported Editors & Agents](#supported-editors--agents)
- [🧹 Resetting a Project](#-resetting-a-project)
- [Documentation](#documentation): setup guides, the skill and workflow
  catalogues, methodology and architecture
- [Peripherals & Sibling Apps](#peripherals--sibling-apps)
- [Branching Strategy](#branching-strategy)
- [Support, Contributing & Security](#support-contributing--security)

<br />

### How it fits together

Your coding agent calls the MCP server, which runs on your machine and is built
from the core package ([`packages/core`](packages/core)). Your agent edits your
files, and the MCP server's `apply_patch` tool can write them too (close-up 2).

The overview comes first. It is followed by a close-up of each part: skills,
code tools, the reflexion loop, usage events, and how work moves between agents
(close-up 5). Colours are the same in every diagram: purple for people and
coding agents, green for the core package and MCP server, and pink for storage
and outside services. Dashed lines are optional or conditional calls. Thick
arrows are writes to code or to a Git repo.

```mermaid
flowchart LR
  agent(("IDE coding agent"))
  desktop(("Claude Desktop<br/>one-file extension"))

  subgraph core["Core · packages/core"]
    mcp["MCP server"]
    libs["Reflexion engine · skills<br/>model resolver"]
  end

  code[("Files on your machine<br/>(your project folder)")]
  ext[("AI providers · Ollama")]
  metrics[("Your metrics server<br/>(optional)")]
  handover[("Your handover repo<br/>(private, optional)")]

  agent -->|"calls MCP tools"| mcp
  desktop -->|"calls MCP tools<br/>(no terminal)"| mcp
  agent ==>|"edits"| code
  agent ==>|"continuity records<br/>(close-up 5)"| handover
  mcp ==>|"reads · apply_patch writes"| code
  mcp -->|"uses"| libs
  libs -->|"model calls"| ext
  mcp -->|"code_search embeddings"| ext
  mcp -.->|"usage events: POST /api/events<br/>(agent token, close-up 4)"| metrics

  classDef actor fill:#e0e7ff,stroke:#4f46e5,stroke-width:1.5px,color:#312e81
  classDef coreNode fill:#dcfce7,stroke:#16a34a,stroke-width:1.5px,color:#14532d
  classDef extNode fill:#ffe4e6,stroke:#e11d48,stroke-width:1.5px,color:#881337
  class agent,desktop actor
  class mcp,libs coreNode
  class code,ext,metrics,handover extNode
```

#### The MCP server

Everything your coding agent does through the MCP server, which runs on your
machine. The server works in **your project folder**: the folder your editor
names, or else the nearest project to **the directory it was started in**
([close-up 2](#2-code-tools) has the exact order). `init` registers it as
`npx -y tech-lead-stack@<major>`, or, run from a clone, as
`node <clone>/packages/core/dist/mcp-server.mjs`. Your editor, or a gateway,
decides which directory that command starts in.

##### 1. Skills, knowledge items and pipelines

An agent gets a skill only from the server: `list_skills` lists the skills of
your [packs](docs/packs.md), and `get_skills` loads one by name. A pack is
turned on by `init`, by the `TLS_PACKS` setting, or by asking (the `add_pack`
tool). The npm package carries the skills in one packed file, `.ai/skills.pack`;
a clone reads its `.ai/skills`, `.ai/pm-skills` and `.ai/hr-skills` folders. The
read guard that `init` adds to your editors refuses a read or search of skill
files on disk, a fetch of the toolbox's GitHub sources, and
`npm`/`pnpm`/`yarn`/`bun` `pack`, `view`, `show`, `info`, `install`, `i` or
`add` of the toolbox package or repository; `npx`, `bunx` and `pnpm dlx` are
allowed. It tells the agent to use `get_skills` (see
[The read guard](docs/editors/claude-code.md#the-read-guard)). With
`TLS_USAGE_LOG=1`, each skill loaded, or not found, adds one line to the local
usage log, `~/.tech-lead-stack/usage.jsonl`, which never leaves your computer
([Local usage log](docs/configuration.md#local-usage-log)).

Workflows, policies and the skill graph come from the toolbox package or its
checkout. If the server finds a client project above its working directory, it
also reads that project's `.ai` overrides. Before any skill loads, by
`get_skills` or by a slash command, the server checks the hook rules in
`.ai/hooks` and can refuse it: those of your project folder (found as the
[code tools](#2-code-tools) find it) and those of the folder the server runs in.
It judges the skill that will really load, by whatever name the call uses. For
the toolbox's own skills it takes what a skill reads from the toolbox's skill
graph, never from a project's copy. When an agent starts a deploy or scale skill
on its own, the server asks you in your editor first (with the agent's reason:
Approve, Deny or Other), also in a project without `.ai/hooks`. It asks you the
same way before an agent marks a knowledge item `human-approved`. Knowledge
items (KIs) are stored in one folder for every project on your computer:
`KI_HOME`, default `~/.knowledge-items`
([docs/knowledge-items.md](docs/knowledge-items.md)). They are optional: with no
folder and no items, everything works. `verify_mission_alignment` writes
`.tls/mission-alignment.json` into your project: the one folder your editor
names, else the folder the server started in. When the editor names more than
one folder, it writes nothing and says to open only the project folder in the
editor, then try again. It also writes nothing when that folder is your home
folder, or the toolbox clone or a folder inside it (reached through a link too),
and says how to point it at the project. `get_skills` and `plan_pipeline` calls
are recorded as telemetry. `record_inquiry_outcome` writes nothing but
telemetry: how an Aristotle session in your editor ended, as counts, never the
conversation.

The same skills are also MCP prompts. When you pick one from your editor's slash
menu (`/tls:<skill>` in Claude Code), the editor sends `prompts/get`, which the
model cannot send. The server returns the skill (the command's launcher only
says to load it, so it is left out), and records the run as started by you. A
skill the agent loads with `get_skills` is recorded as started by the agent.

```mermaid
flowchart LR
  agent(("IDE coding agent"))
  you(("You, in the editor"))
  mcp["MCP server<br/>mcp-server/index.ts"]
  hooks[("Project's .ai/hooks<br/>(your project folder, and<br/>the server's working directory)")]
  own[("Toolbox's own .ai/hooks<br/>questions to you, in every folder")]
  toolbox[("Toolbox files<br/>skills.pack (npm) or .ai/*skills (clone)<br/>policies · launcher stubs")]
  project[("Your project<br/>.ai: own skills, skills.graph.json, policies<br/>.tls/mission-alignment.json")]
  kis[("Knowledge items<br/>KI_HOME (~/.knowledge-items)")]
  telemetry["Usage events<br/>(see close-up 4)"]
  guard["Read guard<br/>editor hook from init"]
  usagelog[("Local usage log<br/>~/.tech-lead-stack/usage.jsonl<br/>(TLS_USAGE_LOG=1)")]
  editors[("Your installed editor files<br/>and read guard")]
  record[("Install record<br/>~/.tech-lead-stack/installed.json")]
  releases[("GitHub releases<br/>(Claude Desktop extension)")]

  agent -->|"skill, pipeline,<br/>KI and alignment tools"| mcp
  agent -.->|"reads a skill file or downloads<br/>the toolbox: refused, use get_skills"| guard
  you -->|"pick a slash command<br/>(prompts/get)"| mcp
  mcp -->|"get_skills and slash commands:<br/>finds the skill first, then checks it,<br/>can refuse"| hooks
  mcp -->|"an agent's call is checked<br/>against these too"| own
  mcp -.->|"agent starts a deploy or scale skill,<br/>or approves a knowledge item:<br/>asks you (Approve · Deny · Other)"| you
  mcp -->|"reads skills, graph, policies"| toolbox
  mcp -.->|"reads, if a client project is found"| project
  mcp -->|"writes .tls/mission-alignment.json"| project
  mcp -->|"reads and writes KIs"| kis
  mcp -->|"prompts, get_skills, plan_pipeline<br/>and record_inquiry_outcome<br/>record events"| telemetry
  mcp -.->|"one line per skill loaded<br/>or not found"| usagelog
  mcp -.->|"at start: brings them up<br/>to this release"| editors
  mcp -->|"add_pack writes a pack;<br/>list_skills reads the packs"| record
  mcp -.->|"at start, only with TLS_UPDATE_URL:<br/>is there a newer download?"| releases

  click mcp "https://github.com/bronz3beard/ai.tech-lead-stack/blob/main/packages/core/src/mcp-server/index.ts"

  classDef actor fill:#e0e7ff,stroke:#4f46e5,stroke-width:1.5px,color:#312e81
  classDef coreNode fill:#dcfce7,stroke:#16a34a,stroke-width:1.5px,color:#14532d
  classDef extNode fill:#ffe4e6,stroke:#e11d48,stroke-width:1.5px,color:#881337
  class agent,you actor
  class mcp,telemetry,guard coreNode
  class hooks,own,toolbox,project,kis,usagelog,editors,record,releases extNode
```

##### 2. Code tools

All of these tools start from one folder, chosen in this order: the MCP client's
first root, npm's `INIT_CWD` (the folder the editor started the server from),
the nearest project above the server's working directory (walk-up), the working
directory (cwd). A slow or failed client-roots query reuses the last answer for
up to a minute, so the folder does not flip.

`repo_map`, `code_search`, `read_region` and `apply_patch` work in a project
folder, never outside it:

- A folder you named (client root, `INIT_CWD`) is the project as it is, even
  when it is a sub-folder of a larger repository: `apps/web` lists, indexes and
  patches only `apps/web`, with its `.tls-index` there.
- A guessed folder (walk-up, cwd) widens to its git top-level.
- Refused, with the cause and fix: a folder that is not inside a git work tree,
  or whose only git repository is at your home folder or the file system root (a
  stray repository, not a project). `apply_patch` still works in the folder
  itself in both cases, and also when git cannot be run, which its answer says.
  A project that would be your home folder or the file system root is always
  refused.

Every successful answer starts with
`project: <folder> (from <client root | INIT_CWD | walk-up | cwd>)`; when the
client sent several roots, the next line names the ones not used. Relative paths
for `read_region` and `apply_patch`, the `.tls-index-ignore` list and the
`.ai/hooks` guards all belong to that project folder (the repository's guards
apply too; see `apply_patch` below).

`discover_stack` differs on purpose: it scans its `root` argument when given,
else the chosen folder as it is (no git check, no widening), because it reads
file names only.

`repo_map` and `code_search` keep an index in the project's `.tls-index` folder,
which ignores itself in git. They index only files git would show
(`git ls-files -co --exclude-standard`), so git-ignored files such as `.env`,
logs and data are never read; a folder that is not a git repository is refused.
Only common source and text files are indexed (such as `.ts`, `.js`, `.mjs`,
`.py`, `.go`, `.sh`, `.sql`, `.toml`, `.md` and `.json`), and nothing in a
folder or file whose name starts with a dot, or in a folder named
`node_modules`, `dist`, `build` or `coverage`. Any other such file is searchable
unless you list it: add gitignore-style patterns to `.tls-index-ignore` in the
project folder to leave files out of the map, the index, search results and
`read_region`. Its patterns are relative to the project folder, also when that
is a sub-folder of the repository. The list can only remove files: a `!` line
re-includes what an earlier line of it left out, never a file git ignores. A
`.tls-index-ignore` that is a symbolic link or a folder is an error, not
silently skipped. Always left out, in any letter case: files named like keys or
credentials (`*.pem`, `*.key`, `id_rsa*`, `id_ed25519*`, `*.p12`, `*.pfx`,
`.npmrc`, `.netrc`), and data, config, shell or SQL files (`.json`, `.yml`,
`.yaml`, `.toml`, `.ini`, `.cfg`, `.conf`, `.properties`, `.txt`, `.xml`,
`.plist`, `.sh`, `.sql` or no extension) named like `*secret*`, `*credential*`
or `service-account*`. Source files such as `secret-manager.ts` stay searchable.
Files over 256 KiB and symbolic links are skipped, at most 20 000 files are
indexed, and answers count what was left out and how to change it.

`repo_map` (optional `tokenBudget`, a positive number, default 100 000) builds
its map when it is missing and reads changed files again before answering.
`code_search` (`query`; optional `k`, 1 to 50, default 5) embeds your query and
the code with a local Ollama (`OLLAMA_URL`, the full address, default
`http://localhost:11434/api/embeddings`; `EMBED_MODEL`, default
`nomic-embed-text`). With no index yet it starts one background build for the
project and answers with plain text matches meanwhile; with up to 5 changed
files it re-embeds them first (for at most 10 s); with more it searches the
existing index, says it is stale and refreshes in the background; with Ollama
unreachable it says so and answers with text matches. A file whose embedding
fails with HTTP 400, 413, 422, 429, 500, 502, 503 or 504 while a tiny probe
still embeds is skipped until it changes or for an hour (a 429 or 5xx chunk is
first tried once more after 2 s, and its skip lasts 5 minutes), and the answer
names the first cause and the fix (delete `.tls-index/index.json` to retry all).
A failed probe, or any other failure (unreachable, 401, 403, model missing),
stops the build without marking that file skipped, and the next answer says why
the last build failed. If `.tls-index` cannot be used or written, the tools
answer from memory and say why. `npm run index:build -- <folder>` in
`packages/core` prebuilds both, which is optional; the folder is used as it is,
like a client root, and named `(from argument)`.

On a very large or slow folder, `discover_stack`, `repo_map` and `code_search`
send a progress message every 25 seconds when the editor takes progress. When it
does not, they answer after 100 seconds with what they have and say the result
was cut short; `repo_map` goes on from there at the next call. Cancelling a call
stops its reading, but not the background build, which other calls use.

`read_region` reads a line range from a file inside the project. It refuses, so
an agent never pulls secrets into its context:

- anything outside the project after following links;
- `.git` and `.tls-index` (any case);
- `.env*` (any case), except the templates [`.env.example`](.env.example),
  `.env.sample` and `.env.template`, which hold no secrets by convention;
- the key and credential names above;
- files git ignores or `.tls-index-ignore` lists, even env templates;
- the toolbox's own skill files: load a skill with `get_skills`.

`apply_patch` writes a file inside the project after checking the project's
`.ai/hooks/*.json` guards, whose globs match paths relative to the project, and,
when the project is a sub-folder of a repository, the repository's `.ai/hooks`
guards too, matched against paths relative to the repository (when git cannot
run, the repository is the nearest folder above with a `.git`, never at or above
your home folder, and every answer and payload carries the git note). A hooks
file it cannot read or parse is reported as a warning in the answer, and the
other hooks files still apply. It refuses `.git`, every `.env*` (templates too),
`.tls-index`, a symbolic link, a path through a file, and a path through a link
to a missing target; missing folders are created. `discover_stack` returns the
folder's languages, file counts and manifests from file names alone; skills take
the stack from it instead of guessing (see [Methodology](docs/methodology.md)).

```mermaid
flowchart LR
  agent(("IDE coding agent"))
  mcp["MCP server<br/>handlers/codebase.ts"]
  index[(".tls-index<br/>built on demand")]
  ollama["Ollama<br/>localhost:11434"]
  hooks[(".ai/hooks<br/>protected paths")]
  files[("Files in the<br/>project folder")]

  agent -->|"repo_map · code_search<br/>read_region · apply_patch<br/>discover_stack"| mcp
  mcp -->|"repo_map, code_search build and read"| index
  mcp -->|"code_search embeds query and code"| ollama
  mcp -->|"apply_patch checks first"| hooks
  mcp -->|"read_region, repo_map<br/>and code_search read"| files
  mcp -->|"discover_stack lists file names"| files
  mcp ==>|"apply_patch writes"| files
  agent ==>|"edits"| files

  click mcp "https://github.com/bronz3beard/ai.tech-lead-stack/blob/main/packages/core/src/mcp-server/handlers/codebase.ts"

  classDef actor fill:#e0e7ff,stroke:#4f46e5,stroke-width:1.5px,color:#312e81
  classDef coreNode fill:#dcfce7,stroke:#16a34a,stroke-width:1.5px,color:#14532d
  classDef extNode fill:#ffe4e6,stroke:#e11d48,stroke-width:1.5px,color:#881337
  class agent actor
  class mcp coreNode
  class index,ollama,hooks,files extNode
```

##### 3. Reflexion from the IDE

`reflexion_loop` starts a run in the background and returns a run id straight
away. Its `tier` is `byo` (your API keys, the default) or `local` (a model on
your own computer). The subscription tiers run in your editor instead: the tool
refuses them and names the skill to load with `get_skills`, because an agent
behind a gateway may have no slash commands. The API keys and models come from
your local settings (`~/.tech-lead-stack/.env` or the editor's MCP config), with
`MODEL_PLANNER` and the other `MODEL_*` variables choosing the models. Progress
is saved to `.reflexion-out/state.json`, or to your OS temp directory when the
server runs inside another project. The state file keeps the `projectName` the
run started with. Poll `reflexion_status` for the result: for a finished run it
gives the final plan and changes nothing. When the revisions ran out before the
plan passed, it says that the plan is not approved. Use `reflexion_resume` to
continue a paused run with the same local settings and project. Each step is
also sent as a usage event (close-up 4), and your coding agent applies the final
plan.

`reflexion_resume` waits for several model calls, which can take minutes, and
many editors and gateways give up on a silent call after a while. So:

- **The editor takes progress** (it sent a progress token): it gets a message at
  each step and every 25 seconds in between, and the answer when the run stops.
- **It does not:** the tool answers within 100 seconds. A run that needs longer
  goes on in the background, and the answer says to follow it with
  `reflexion_status`. When it fails there, its status is `STOPPED(error)`, and
  `reflexion_resume` goes on from its last saved step.
- **You cancel the call:** the model calls stop, and the run stays at its last
  saved step, ready to be resumed. Cancelling `reflexion_loop` does not stop its
  run, which works in the background.
- **A run that is still at work** cannot be resumed a second time: the tool
  refuses and says so.
- **The editor closes the server:** every run stops within 2 seconds and can be
  resumed from its last saved step.

```mermaid
flowchart LR
  agent(("IDE coding agent"))
  mcp["MCP server<br/>handlers/reflexion.ts"]
  env[("Your local settings<br/>~/.tech-lead-stack/.env")]
  engine["Reflexion engine<br/>engine.ts"]
  runner["Model runner<br/>providers-env"]
  ai["AI model providers,<br/>or the model on your computer"]
  filestore["FileStateStore"]
  files[(".reflexion-out/state.json<br/>or OS temp dir")]
  telemetry["Usage events<br/>(see close-up 4)"]

  agent -->|"reflexion_loop · status · resume<br/>cancel a resume"| mcp
  mcp -->|"runs the loop in the background;<br/>stops a resume on cancel,<br/>any run on exit"| engine
  engine -->|"drafts and critiques"| runner
  env -->|"API keys and MODEL_* models,<br/>or LOCAL_MODEL_*"| runner
  runner -->|"byo: your keys<br/>local: no key"| ai
  engine -->|"saves progress"| filestore
  filestore -->|"state + projectName"| files
  mcp -->|"records each step<br/>with the project"| telemetry
  mcp -->|"run id, progress, then status,<br/>questions and final plan"| agent

  click mcp "https://github.com/bronz3beard/ai.tech-lead-stack/blob/main/packages/core/src/mcp-server/handlers/reflexion.ts"
  click engine "https://github.com/bronz3beard/ai.tech-lead-stack/blob/main/packages/core/src/lib/ai/reflexion/engine.ts"
  click runner "https://github.com/bronz3beard/ai.tech-lead-stack/blob/main/packages/core/src/lib/ai/reflexion/providers-env.ts"
  click filestore "https://github.com/bronz3beard/ai.tech-lead-stack/blob/main/packages/core/src/lib/ai/reflexion/state-store.ts"

  classDef actor fill:#e0e7ff,stroke:#4f46e5,stroke-width:1.5px,color:#312e81
  classDef coreNode fill:#dcfce7,stroke:#16a34a,stroke-width:1.5px,color:#14532d
  classDef extNode fill:#ffe4e6,stroke:#e11d48,stroke-width:1.5px,color:#881337
  class agent actor
  class mcp,engine,runner,filestore,telemetry coreNode
  class env,ai,files extNode
```

##### 4. Where usage events go

Usage events are optional. The MCP server sends them to a metrics server you
name, and sends nothing unless `TECH_LEAD_STACK_URL` (its address) and
`TECH_LEAD_API_KEY` (an agent token from it) are both set. Its event client
posts each event to `POST /api/events` on that server. The MCP server has no
database access: the metrics server checks the token, decides who sent the event
and stores it. Each event waits in a small file on your computer until that
server has it, so an outage loses nothing until 5,000 events wait (then the
oldest go), and never slows a skill down.

An event says which skill or tool ran, for which project and git branch, how
long it took and whether it worked, and which MCP method asked for it, so a
skill you picked from the slash menu can be told apart from one the agent
loaded. Reflexion steps carry no branch and no time taken. Everything an event
holds, and the answers the server may give:
[Usage metrics](docs/usage-metrics.md#level-2-a-metrics-server). What each
`kind` of event means: [Analytics](docs/methodology.md#analytics).

```mermaid
flowchart LR
  mcpcalls["MCP prompts · get_skills · plan_pipeline<br/>record_inquiry_outcome<br/>reflexion_loop · reflexion_resume"]
  client["Event client<br/>event-client.ts"]
  waiting[("Waiting events<br/>~/.tech-lead-stack/events")]
  metrics[("Your metrics server<br/>POST /api/events")]

  mcpcalls -->|"records events<br/>branch (not on reflexion steps):<br/>the editor's one folder<br/>(MCP roots)"| client
  client -.->|"POST with the agent token<br/>only with URL + token"| metrics
  client -.->|"saved first; removed once stored<br/>or refused with 400"| waiting
  waiting -.->|"sent again later"| client

  click client "https://github.com/bronz3beard/ai.tech-lead-stack/blob/main/packages/core/src/mcp-server/event-client.ts"

  classDef coreNode fill:#dcfce7,stroke:#16a34a,stroke-width:1.5px,color:#14532d
  classDef extNode fill:#ffe4e6,stroke:#e11d48,stroke-width:1.5px,color:#881337
  class mcpcalls,client coreNode
    class metrics,waiting extNode
```

#### Between agents

##### 5. Handovers and resume

`/tls:project-status`, `/tls:project-resume`, `/tls:handover-prepare` and
`/tls:handover-resume` run the `tech-lead-stack continuity` command in your
project. It only reads the project's git, and keeps one continuity record per
work item in a separate private handover repository that you own, so the project
stays clean. It writes the record into your local clone and never pushes: you
push the handover, and a cloud agent pushes only its own branch when its rules
allow. Slices and work items still come from the Slice Ledger and ClickUp. Setup
and the full flow: [docs/handovers.md](docs/handovers.md).

```mermaid
flowchart LR
  you(("You"))
  agent(("Local or cloud<br/>coding agent"))
  cli["continuity command<br/>cli/continuity.ts"]
  project[("Project repo<br/>read-only")]
  store[("Handover repo<br/>private · one record per work item")]
  clickup["ClickUp<br/>read-only"]

  agent -->|"status · prepare · receive"| cli
  cli -->|"reads git"| project
  cli ==>|"writes the record<br/>in your local clone"| store
  you ==>|"reviews and pushes"| store
  agent -.->|"cloud agent: its own branch only,<br/>if its rules allow"| store
  agent -.->|"reads tasks"| clickup

  click cli "https://github.com/bronz3beard/ai.tech-lead-stack/blob/main/packages/core/src/cli/continuity.ts"

  classDef actor fill:#e0e7ff,stroke:#4f46e5,stroke-width:1.5px,color:#312e81
  classDef coreNode fill:#dcfce7,stroke:#16a34a,stroke-width:1.5px,color:#14532d
  classDef extNode fill:#ffe4e6,stroke:#e11d48,stroke-width:1.5px,color:#881337
  class you,agent actor
  class cli coreNode
  class project,store,clickup extNode
```

<br />

> [!NOTE] **Running behind an MCP gateway.** An MCP gateway (a proxy between
> your editor and this stack's MCP server, for example one that answers easy
> prompts with a small local model) can condense tool and skill payloads before
> they reach your editor's context window. See
> [the gateway guide](docs/mcp-proxy-setup.md) to set one up.

## Commands Quick Reference

In Claude Code each command is `/tls:<name>`; in other editors, ask for the
skill by name. Your editor's menu shows each one as `<category> · <summary>`
(the summary alone when a skill has no category). These all come with the
Developer pack; the product manager, recruiting and design commands come with
their [packs](docs/packs.md).

| What you're doing                 | Call this                    | Key principle                                                                    |
| :-------------------------------- | :--------------------------- | :------------------------------------------------------------------------------- |
| **Leading a multi-agent team**    | `/dev-team`                  | Orchestrates sub-agents safely in parallel.                                      |
| **Deep architecture planning**    | `/plan`                      | Full codebase audit, solid vertical slices.                                      |
| **Fast lean tasks**               | `/plan-quick`                | High velocity for smaller changes.                                               |
| **Breaking down tickets**         | `/vertical-slice`            | Fewest slices, <= 2d / <= 24 files, checked.                                     |
| **Local pre-commit check**        | `/code-review`               | 5 checks: spec, architecture, a11y, speed, evidence.                             |
| **Visual testing**                | `/verify-changes`            | Playwright-powered before/after screenshots.                                     |
| **Fixing QA/Regression feedback** | `/regression-bug-fix`        | Maps impact and remediates safely.                                               |
| **Merging to main**               | `/pr-automator`              | Synthesized diffs with visual proof.                                             |
| **Full feature loop (Sandbox)**   | `/feature-orchestrator`      | End-to-end implementation from idea.                                             |
| **Asking codebase questions**     | `/ask`                       | High-density technical advice.                                                   |
| **Thinking a problem through**    | `/aristotle`                 | Questions first; the answer when you ask.                                        |
| **Seeing how the code works**     | `/show-it`                   | Cheapest visual that carries the idea.                                           |
| **Exploring a big system**        | `/show-it-deep`              | Interactive diagram via archify (opt-in).                                        |
| **Measuring AI adoption**         | `/ai-impact-baseline`        | Same metrics before vs after AI, visualised.                                     |
| **Forecasting a roadmap**         | `/roadmap-delivery-forecast` | A range of dates from finished work: [guide](docs/roadmap-delivery-forecast.md). |
| **Where does the work stand?**    | `/project-status`            | From records and evidence, never memory.                                         |
| **Picking work up again**         | `/project-resume`            | Next eligible slice; nothing redone.                                             |
| **Handing to another agent**      | `/handover-prepare`          | Prepared is not sent: you push.                                                  |
| **Receiving a handover**          | `/handover-resume`           | Verify against the repo before resuming.                                         |

## Which tier am I on?

| Your plan                        | Loop to call             | Dev-team to call   | Capabilities & Isolation                                                                      |
| :------------------------------- | :----------------------- | :----------------- | :-------------------------------------------------------------------------------------------- |
| **API keys (Gemini+Anthropic)**  | `reflexion-loop`         | `dev-team`         | Dual-model SDK enforcement (`validateDistinctModels`), 3+ parallel lanes, uncapped.           |
| **$100-a-month subscription**    | `reflexion-loop-sub-max` | `dev-team-sub-max` | Max 2 parallel lanes, git worktrees, L0–L3 cross-vendor verify, 60 turn budget.               |
| **$20-a-month subscription**     | `reflexion-loop-sub-pro` | `dev-team-sub-pro` | Single-lane pair (no worktrees), L0–L3 cross-vendor verify, 20 turn budget, capped at M size. |
| **A model on your own computer** | `reflexion-loop-local`   | `dev-team-local`   | Fully offline, single lane, same-model self-critique, capped at M size.                       |

The `reflexion_loop` MCP tool runs the first and last rows (`tier: "byo"` or
`"local"`). The subscription loops run in your editor, as their commands.

How to decide, the current platform facts, and what the L0–L3 isolation levels
mean: [Choosing a tier](docs/tiers.md).

## Requirements

- **Node.js 26 or later**
- **RTK (Rust Token Killer)**: `init` and [`install.sh`](install.sh) install the
  release the toolbox is tested with, after checking the installer's hash
  (pinned in
  [`packages/core/src/install/rtk-pin.mjs`](packages/core/src/install/rtk-pin.mjs)).
  `init --no-rtk` leaves RTK alone, in later runs too, until `init --rtk`.
- **GitHub CLI (gh)**: Required for automated PR management.
- **Browsers (Playwright)**: `npx playwright install chromium`
- **Firecrawl API**: (Optional) For `ui-spec-generator` and
  `design-system-review` to read external links (`firecrawl_scrape`).

## Set this up with an AI assistant

There's a prompt you can paste into any AI coding assistant (Claude Code,
Cursor, Gemini, Codex, or a plain chat window). It checks your computer, asks
how technical you are and what you want help with, sets everything up from npm
or from your own clone (for every Claude Code profile you use), and ends with a
short "start here" summary. If something you need is missing, it stops, tells
you how to get it, and carries on when you're ready. Keys never go through the
chat.

**[Get the prompt](docs/agent-setup.md)**, paste it into your assistant, and
answer its questions. Afterwards, keep asking it about the skills, the dev team,
the reflexion loop and usage metrics. The same page lists five things to check
before you trust the result, and a block to keep in `AGENTS.md`.

Moving from a downloaded folder? The prompt handles that too: it removes the old
setup, then does a fresh install. To do it step by step yourself, including
keeping your old settings, follow
[Switch Tech-Lead Stack to npm](docs/switch-to-npm.md).

## 🚀 Quick Start

### 1. Installation

**Only need the MCP server?** It is published on npm as
[`tech-lead-stack`](https://www.npmjs.com/package/tech-lead-stack), with the
skills bundled. Point your MCP client at `npx -y tech-lead-stack`, for example
in Claude Code:

```bash
claude mcp add tls -- npx -y tech-lead-stack
```

Under the name `tls`, Claude Code lists the skills as slash commands,
`/tls:<skill> (MCP)`, and each one you pick is recorded as started by you.

Or let it set up every editor on this computer for you:

```bash
npx -y tech-lead-stack@latest init
```

That installs the Developer pack. Add `--design`, `--pm` or `--hr` for the
design, product manager or recruiting pack, now or later
([Packs](docs/packs.md)), or just ask your assistant to "add the recruiting
skills". Add `--usage-log` to keep a list of the skills you use, on this
computer only; `tech-lead-stack usage` sums it up.

Behind a gateway, add the entry that `tech-lead-stack mcp-entry` prints to your
gateway, then run `init --behind-gateway`: it never edits the gateway, and adds
a prompts-only `tls` entry if the gateway does not pass MCP prompts, so your
slash commands still come from the toolbox. See
[Without a clone: start the stack with npx](docs/mcp-proxy-setup.md#without-a-clone-start-the-stack-with-npx).

For the full stack (IDE commands, project linking), clone this repo and link it
globally for easy access:

```bash

# Recommended: link the repo's own commands once, no hardcoded paths.
# Run this inside the tech-lead-stack checkout:
#   npm link
# That gives you `lead-init --link .`, `lead-clean` and `lead-run` everywhere.

# Alternative: shell aliases, if you would rather not link globally.
# Add these to your ~/.zshrc, replacing the path with your checkout.
alias lead-init='bash /path/to/tech-lead-stack/install.sh --link .'

# Cursor: register skills globally (~/.cursor/skills/) and link this project
# (add --ide-only to leave the project alone)
alias lead-init-cursor='bash /path/to/tech-lead-stack/install.sh --link . --ide cursor'

# Continue: register skills and MCP globally (~/.continue/config.yaml) and link
# this project (add --ide-only to leave the project alone)
alias lead-init-continue='bash /path/to/tech-lead-stack/install.sh --link . --ide continue'

# Claude Code: runs init from this clone, so /tls:<skill> are the "tls" server's
# MCP prompts (beside your gateway when you have one), globally.
alias lead-init-claude='bash /path/to/tech-lead-stack/install.sh --link . --ide claude-code'

# Add an IDE to a project you already linked, without re-running the full install
alias lead-ide-only='bash /path/to/tech-lead-stack/install.sh --link . --ide-only --ide'

```

### 2. Initialize a Project

Navigate to any repository you want to automate and run the new alias (after
`npm link` instead of the alias: `lead-init --link .`):

```bash

lead-init

```

It links `.ai/rtk-run`, `.ai/policies`, `.ai/hooks` and `.agents` into the
project (never a skill folder), and `AGENTS.md` unless the project already has
one. Agents run stack tools there with `./.ai/rtk-run run <tool>`;
`./.ai/rtk-run list` shows them. In a project set up only with
`npx tech-lead-stack init`, `./.ai/rtk-run` runs the seven tools the npm package
ships and explains that the others need a clone; init leaves a `.ai/rtk-run`
linked from a clone alone
([details](docs/install-and-uninstall.md#running-stack-tools-airtk-run)).

### Next steps

- Set up your editor: see
  [Supported Editors & Agents](#supported-editors--agents) below.
- Connect the MCP server directly, through [`install.sh`](install.sh), or behind
  a gateway: [Running the MCP server](docs/running-the-mcp-server.md).
- Choose models per role, or run fully offline:
  [Configuration](docs/configuration.md).
- Every install flag, and how to remove everything again:
  [Install, Link & Uninstall](docs/install-and-uninstall.md).

## Supported Editors & Agents

| Client               | Installer flag      | Verified                  | Notes                                                                                                                                                                                                |
| :------------------- | :------------------ | :------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Antigravity          | `--ide antigravity` | ⚠️ Configured, unverified | Hooks only: `init` sets up the read guard (not confirmed in a session yet); MCP and workflows are registered by hand, and that part is tested. See [Antigravity Setup](docs/editors/antigravity.md). |
| Claude Code          | `--ide claude-code` | ✅ Tested                 | `/tls:<skill>` slash commands served as MCP prompts (with `init`) plus user-scope MCP. See [Claude Code Setup](docs/editors/claude-code.md#claude-code-setup).                                       |
| Cline                | `--ide cline`       | ✅ Tested                 | MCP-only. Also reads `AGENTS.md`. See [Cline Setup](docs/editors/cline.md#cline-setup).                                                                                                              |
| Claude Desktop       | auto-detected       | ⚠️ Configured, unverified | MCP-only. `init` configures it when its config file is found. With no terminal, use the one-file extension instead ([Easy setup](docs/easy-setup.md)); use one, not both.                            |
| Codex                | `--ide codex`       | ⚠️ Configured, unverified | Hooks only: `init` sets up the read guard; add the MCP entry with `codex mcp add`. See [Codex Setup](docs/editors/codex.md).                                                                         |
| Continue             | `--ide continue`    | ⚠️ Configured, unverified | Writes `~/.continue/config.yaml` and prompts; not yet smoke-tested end to end.                                                                                                                       |
| Cursor               | `--ide cursor`      | ⚠️ Configured, unverified | Writes `~/.cursor/skills/` and `~/.cursor/mcp.json`; not yet smoke-tested end to end.                                                                                                                |
| Gemini CLI / Desktop | `--ide gemini`      | ⚠️ Configured, unverified | MCP-only. Merges into `~/.gemini/settings.json`. Gemini CLI also lists MCP prompts; not tested here. See [Gemini Setup](docs/editors/gemini.md#gemini-cli--gemini-desktop-setup).                    |

A clone install is removed with `lead-clean --global --apply`, an npm install
with `npx -y tech-lead-stack@latest uninstall --apply`. Only `uninstall` takes
out the read guard; from a clone, run
`node <clone>/packages/core/dist/mcp-server.mjs uninstall --apply` for that.

"Verified" means a real session invoked a skill through that client and the MCP
`get_skills` call succeeded. Anything marked unverified is wired up and expected
to work, but has not been confirmed by hand. Reports welcome.

## 🧹 Resetting a Project

Full detail lives in
[Install, Link & Uninstall](docs/install-and-uninstall.md#install-link--uninstall).
This is the short version.

**Unlink one project.** The default. Removes the `.ai/rtk-run`, `.ai/policies`,
`.ai/hooks` (or an earlier install's `.ai`), `.agents` and `AGENTS.md` symlinks
that point into a toolbox clone (your own links stay), an older install's
`rtk.json`, and the copied pull request template. The `.rtk` folder and the
lines that `rtk init` added to `CLAUDE.md` stay. Your editor setup keeps working
for every other project you have linked.

```bash
lead-clean                    # the current directory
lead-clean ../other-project   # somewhere else
lead-clean --dry-run          # preview, delete nothing
```

**Remove the editor setup from this machine.** Opt-in, and previews unless you
add `--apply`. Covers every platform at once: Claude Code, Cursor, Continue,
Cline, Gemini and Claude Desktop. It leaves the read guard in place; the
`uninstall` command above removes it.

```bash
lead-clean --global           # unlink this project, show what else would go
lead-clean --global --apply   # remove it
```

It deletes only what points at your checkout. An unrelated MCP server in the
same config file survives, as do your account and session state. Every JSON file
it edits is backed up to `<file>.bak` first; an older `.bak` is kept as
`<file>.bak.1`, `.bak.2` and so on.

**Safety.** Cleanup refuses to run against your home directory, the filesystem
root, or the tech-lead-stack repository itself. A copied file you have since
edited, such as a customised pull request template, is kept and reported rather
than deleted.

**Without `npm link`**, call the script directly:

```bash
bash /path/to/tech-lead-stack/scripts/cleanup.sh .
```

## Documentation

**Getting set up**

| Document                                                             | What it covers                                                                                                       |
| :------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------- |
| [Set this up with an AI assistant](docs/agent-setup.md)              | A prompt that checks your computer, interviews you, sets everything up, and answers questions.                       |
| [Switch Tech-Lead Stack to npm](docs/switch-to-npm.md)               | Moving from a downloaded folder: remove the old setup, keep your settings if you like, install fresh.                |
| [Choosing a tier](docs/tiers.md)                                     | The tier decision guide, current platform facts, and the L0–L3 model isolation levels.                               |
| [Running the MCP server](docs/running-the-mcp-server.md)             | The three ways to connect: direct, [`install.sh`](install.sh), or through a proxy. Building the standalone artifact. |
| [Configuration](docs/configuration.md)                               | Model routing per role, the offline local tier, the usage log, `KI_HOME` and `TLS_REPO`.                             |
| [Install, Link & Uninstall](docs/install-and-uninstall.md)           | Every installer flag, what each platform gets, and how to remove it all.                                             |
| [Packs](docs/packs.md)                                               | The Developer pack everyone gets, the three optional packs, the command for each, and upgrades.                      |
| [Using the stack in other projects](docs/using-in-other-projects.md) | What the project link holds, and why a chat with no MCP server cannot run the skills.                                |

**Editor setup:** [Antigravity](docs/editors/antigravity.md) ·
[Claude Code](docs/editors/claude-code.md) · [Cline](docs/editors/cline.md) ·
[Codex](docs/editors/codex.md) · [Continue](docs/editors/continue.md) ·
[Cursor](docs/editors/cursor.md) ·
[Gemini CLI & Desktop](docs/editors/gemini.md)

**Reference**

| Document                                                       | What it covers                                                                                                              |
| :------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------- |
| [Available skills](docs/skills.md)                             | The engineering and design skills by lifecycle phase, with the estimated context footprint. Generated from the skill files. |
| [Workflow catalogue](docs/workflows.md)                        | All engineering, product management and HR workflows.                                                                       |
| [Usage metrics](docs/usage-metrics.md)                         | Counting the skills you use at three levels, each off until you turn it on.                                                 |
| [Knowledge items](docs/knowledge-items.md)                     | Notes agents save and read back in later sessions, kept in one folder for every project (`KI_HOME`).                        |
| [The Aristotle skill](.ai/skills/aristotle-maieutic-engine.md) | The Socratic tutor for any subject: its rules, hint ladder and templates. "Maieutic" is said "may-YOO-tik".                 |
| [Which skills fit your local model](docs/local-model-fit.md)   | What each skill's `minModelClass` floor means, which skills need a bigger model, and how to change a floor.                 |
| [Visual explanations](docs/visual-explanations.md)             | `show-it` and `show-it-deep`: which to use, what each costs, and setting up archify.                                        |
| [Handovers and resuming work](docs/handovers.md)               | Switching between local and cloud agents or models mid-slice, and the private handover repository.                          |
| [Handovers Q&A](docs/handovers-faq.md)                         | Why and when to use handovers, what travels, how records are checked, and what can go wrong.                                |
| [Methodology](docs/methodology.md)                             | The four pillars, skill handoffs, policies, execution targets, analytics and the Reflexion loop.                            |
| [Architecture](docs/architecture.md)                           | How RTK and the MCP server fit together, and how skills are discovered.                                                     |
| [CI/CD](docs/ci.md)                                            | What CI validates, and a fix for the "profile locked" browser error.                                                        |
| [The control ladder](docs/control-ladder.md)                   | The rungs file: how a rung is proposed, activated and retired, and what CI enforces.                                        |
| [Retro](docs/retro.md)                                         | The propose-only retrospective: what it reads, the modes, and the approval gate in your terminal.                           |
| [Resources](docs/resources.md)                                 | Methodology sources, tooling and editor documentation.                                                                      |

**Guides, designs and decisions**

| Document                                                                                                                       | Purpose                                                         |
| :----------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------- |
| [`docs/using-the-dev-team.md`](./docs/using-the-dev-team.md)                                                                   | Guide to operating the dev-team orchestrator.                   |
| [`docs/skill-readiness.md`](./docs/skill-readiness.md)                                                                         | Status of skill readiness.                                      |
| [`docs/mcp-proxy-setup.md`](./docs/mcp-proxy-setup.md)                                                                         | Use the toolbox behind a gateway, with worked examples.         |
| [`docs/reflexion-issue-runner.md`](./docs/reflexion-issue-runner.md)                                                           | Running reflexion as a GitHub issue loop.                       |
| [`docs/releasing.md`](./docs/releasing.md)                                                                                     | How to cut a release and approve the npm version.               |
| [`docs/skill-loading-eval.md`](./docs/skill-loading-eval.md)                                                                   | Checks that agents load skills from the server, not from files. |
| [`docs/designs/2026-07-08-agentic-dev-team-design.md`](./docs/designs/2026-07-08-agentic-dev-team-design.md)                   | Design doc for the dev team orchestrator.                       |
| [`docs/designs/2026-07-08-reflexion-loop-v2-interview-gate.md`](./docs/designs/2026-07-08-reflexion-loop-v2-interview-gate.md) | Design doc for the reflexion loop.                              |
| [`docs/decisions/0001-packaging.md`](./docs/decisions/0001-packaging.md)                                                       | ADR 0001: Packaging and Dependencies.                           |
| [`docs/decisions/0002-lifecycle-paradigm.md`](./docs/decisions/0002-lifecycle-paradigm.md)                                     | ADR 0002: 9-Phase Lifecycle Paradigm.                           |
| [`docs/decisions/0003-execution-targets.md`](./docs/decisions/0003-execution-targets.md)                                       | ADR 0003: Agent Execution Targets.                              |

## Peripherals & Sibling Apps

These live in their own repositories:

- **An MCP gateway**: any MCP proxy can sit in front of this stack's MCP server.
  See [the gateway guide](docs/mcp-proxy-setup.md). The toolbox needs none, and
  names none.

## Branching Strategy

This repository enforces **Trunk Based Development** with a rebase-first
workflow and squash-and-merge PRs.

For detailed day-to-day workflow examples and guidelines for both developers and
AI agents, please refer to the
[Branch Management Strategy](./BRANCH_MANAGEMENT.md) document.

## Support, Contributing & Security

- **Need help?** See [SUPPORT.md](SUPPORT.md).
- **Found a bug or want to contribute?** See [CONTRIBUTING.md](CONTRIBUTING.md).
- **Found a security vulnerability?** Report it privately as described in
  [SECURITY.md](SECURITY.md). Do not open a public issue.
- **Licence:** [MIT](LICENSE).

---

Questions or feature requests?
[Open an issue](https://github.com/bronz3beard/ai.tech-lead-stack/issues) or
[join the discussion](https://github.com/bronz3beard/ai.tech-lead-stack/discussions)
on GitHub.
