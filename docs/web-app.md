# The Web App

[← Back to the README](../README.md)

The repo provides a hosted web surface at
[https://ai-tech-lead-stack.vercel.app](https://ai-tech-lead-stack.vercel.app).
**Note:** The website/chat surface is READ-ONLY and returns a plan plus a
copy-paste IDE prompt; only the IDE/MCP surface edits code.

| Route                              | Purpose                                            |
| :--------------------------------- | :------------------------------------------------- |
| `/signin`                          | Sign in (GitHub, or email and password)            |
| `/register`                        | Email sign-up for PM, designer or QA               |
| `/chat`                            | Read-only advisory interface                       |
| `/dashboard`                       | Usage, spend and agentic health metrics            |
| `/reflexion`                       | Web frontend for the Reflexion loop                |
| `/skills/roles`                    | Role definitions                                   |
| `/skills/solutioning`              | Collaborative solutioning interface                |
| `/skills/aristotle`                | Socratic thinking partner                          |
| `/skills/new`                      | New skill scaffolding                              |
| `/feature-development/discovery`   | Phase 0 Discovery interface                        |
| `/feature-development/in-progress` | Implementation tracker                             |
| `/design-review`                   | Design system and PR review interface              |
| `/onboarding`                      | Onboarding interface for new devs                  |
| `/settings`                        | API keys, agent tokens, passkeys and Agent routing |
| `/approvals`                       | Approve a commit's review with your passkey        |

## Run it on your own machine

You need Node.js 22.5 or later, pnpm (`corepack enable` turns it on), and a
Postgres database. The steps below use Docker for the database; any Postgres
works if you change `DATABASE_URL`.

1. Get the code and install it:

   ```bash
   git clone https://github.com/bronz3beard/ai.tech-lead-stack.git tech-lead-stack
   cd tech-lead-stack
   pnpm install
   ```

2. Create your settings file. Everything lives in this one `.env` at the top of
   the repo; the web app and the database tools both read it.

   ```bash
   cp .env.example .env
   ```

   Then fill in two values:
   - `NEXTAUTH_SECRET`: paste the output of `openssl rand -base64 32`.
   - `ENCRYPTION_KEY`: paste the output of `openssl rand -hex 32`. Keep it safe:
     if it changes, API keys saved in `/settings` can no longer be read.

   `DATABASE_URL` already points at the Docker database from the next step.

3. Start the database and create its tables:

   ```bash
   docker compose up -d db
   pnpm db:migrate
   ```

4. Start the web app, then open http://localhost:3000 and sign up with an email
   and password:

   ```bash
   pnpm web:dev
   ```

   To see every project, add your email to `SUPER_ADMIN` in `.env`. GitHub
   sign-in is optional; it needs `GITHUB_ID` and `GITHUB_SECRET` from a
   [GitHub OAuth app](https://github.com/settings/developers) whose callback URL
   is `http://localhost:3000/api/auth/callback/github`.

**Usage metrics.** The dashboard shows what the MCP server records. A shared
database is not enough: the MCP server sends its events to this dashboard with
an agent token. See [Usage events sent by agents](#usage-events-sent-by-agents)
for the two settings it needs.

## Hosting it yourself

Host it wherever you like: a Node.js server, a container platform, or a
serverless host such as Vercel. Whichever you pick:

1. **Use a hosted Postgres** (for example Neon, Railway or Supabase) and put its
   connection string in `DATABASE_URL`. Managed hosts need TLS settings; see
   `DATABASE_SSL_MODE` in [`.env.example`](../.env.example).
2. **Set the same variables as your `.env`** in the host's settings, with
   `NEXTAUTH_URL` changed to your public address. If you use GitHub sign-in,
   change the OAuth app's callback URL to match. [Passkeys](#passkeys) belong to
   this address too: change it and everyone's passkeys stop working there.
3. **Create or update the tables** from your computer, pointed at the hosted
   database. Run it again after each upgrade:

   ```bash
   DATABASE_URL="<hosted connection string>" pnpm db:migrate
   ```

   On Vercel, a production build does this itself: the dashboard's `build`
   script first runs `scripts/migrate-on-deploy.mjs`, which applies pending
   migrations when `VERCEL_ENV` is `production` and fails the build if they
   fail, so Vercel keeps serving the last good deploy. Preview builds never
   migrate, so an unmerged branch cannot change the production database.

4. **Build and start:**

   ```bash
   pnpm --filter @bronz3beard/tls-dashboard build
   pnpm --filter @bronz3beard/tls-dashboard start
   ```

To see an MCP server's usage, give it this dashboard's address and an agent
token with **Send usage events** (see [Agent tokens](#agent-tokens)) in
`~/.tech-lead-stack/.env`:

```bash
TECH_LEAD_STACK_URL="https://<your dashboard>"   # http only for localhost
TECH_LEAD_API_KEY="tls_..."
```

Without both, the MCP server records nothing and says so once on stderr.

## Agent tokens

An agent that runs a workflow has no browser session, so it cannot sign in to
the dashboard. An agent token lets it act for you instead. Create one under
**Settings → Agent Tokens**:

- **One project.** A token works on the one project you pick and nowhere else.
  The two exceptions are **Send usage events** and **Check review approvals**,
  which cover every project you can access (see
  [Usage events](#usage-events-sent-by-agents) and [Approvals](#approvals)). The
  form says so under **Project**, shows a note when you tick either scope, and
  the token list marks such a token "Usage events and approvals: every project
  you can access".
- **Scopes.** You pick what it may do: read the project's design system path,
  notify developers on Discord, create design-review sessions, send usage
  events, or check review approvals.
- **Expiry.** 30, 90 or 365 days. No token lasts forever.

The token starts with `tls_` and is shown once, when you create it. **Copy**
says "Copied" when it worked, and tells you to copy by hand when the browser
refuses. Copy it into the agent's environment and never into a prompt, a log or
a commit. The agent sends it as `Authorization: Bearer <token>`.

A token acts as you, so it can never do more than you can. It stops working
when:

- it expires;
- you revoke it in the same tab, effective from the agent's next request;
- you lose access to its project.

**Why the dashboard cannot show it again:** only a SHA-256 hash of the token is
stored, plus its first 12 characters so you can tell your tokens apart. Someone
who reads the database cannot use what they find. If you lose a token, revoke it
and create a new one.

These calls accept a token, each only with its scope. The first three work only
for the token's project: a token for another project, or without the scope, gets
`404`, the same answer as a project that does not exist. The usage-events and
approvals calls cover every project you can access, and a token without the
scope gets `403` (see
[Usage events sent by agents](#usage-events-sent-by-agents) and
[Approvals](#approvals)).

| Call                              | Scope                         | Used by                                                      |
| --------------------------------- | ----------------------------- | ------------------------------------------------------------ |
| `GET /api/projects/<id>/settings` | Read project settings         | `ui-spec-generator` step 1c; returns only `designSystemPath` |
| `POST /api/notify/devs`           | Notify developers on Discord  | `ui-spec-generator` step 5                                   |
| `POST /api/design-review`         | Create design-review sessions | `pr-design-review-init` step 2; the review belongs to you    |
| `POST /api/events`                | Send usage events             | The MCP server, for every skill load and loop step           |
| `GET /api/events`                 | Send usage events             | `doctor`: checks the token and stores nothing                |
| `GET /api/approvals`              | Check review approvals        | The toolbox, before a deploy or scale skill (never approves) |

Every other call needs a browser session, including changing project settings
and reading, updating or deleting a design review. The workflows read the token
from the `TECH_LEAD_API_KEY` environment variable.

**Rate limit:** 60 calls a minute per token. The 61st call in a minute gets
`429` with a `Retry-After` header giving the seconds until the minute ends.
Calls from a browser session are not counted. The count is kept in the database
in one atomic update, so calls that arrive together cannot slip past it and
several dashboard servers share it.

### Usage events sent by agents

`POST /api/events` stores one usage event (a skill load, an LLM call, a loop
step). It needs a token with **Send usage events**; a browser session gets
`403`, because the dashboard writes its own rows on the server. The server, not
the sender, decides who and where:

| Field                 | Set by the server to                                                                                                                                                   |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `actorType`           | `AGENT`, always                                                                                                                                                        |
| `origin`              | `mcp` (rows the dashboard writes itself carry `web`)                                                                                                                   |
| `domain`              | the skill's domain (`eng`, `shared`, `product`, `hiring`) from its frontmatter; none when the row is not a skill                                                       |
| `userId`, `userEmail` | the token's user                                                                                                                                                       |
| `apiTokenId`          | the token, so every row it sent can be found                                                                                                                           |
| `projectName`         | the sender's project name if you can access that project; any other name is kept in `claimedProjectName`, which no project's dashboards read; no name gives no project |
| `createdAt`           | the time the server received it                                                                                                                                        |
| `environment`         | the dashboard's own                                                                                                                                                    |
| `totalCost`           | priced on the server from the model and token counts                                                                                                                   |

A body that sends any of these fields gets `400`, as does a body that fails
validation; the answer names the fields, never their values. Each event carries
an `eventId` (a UUID). A retry with the same `eventId` is stored once and
answers `200 { "duplicate": true }`; a new event answers `201 { "id" }`. On
`503` nothing was stored, so retry with the same `eventId`.

`GET /api/events` checks a token without storing anything: `204` means the token
may send events; `401`, `403` and `429` mean the same as for `POST`.
`npx tech-lead-stack doctor` uses it to report whether usage metrics are on.

What the server cannot check: the token counts, model name and skill name come
from the sender. A token holder can only add rows as its own user, marked
`AGENT`, to projects that user can access, and `apiTokenId` finds them all. Its
LLM calls are shown as reported and never added to spend (see
[Reading the usage dashboard](#reading-the-usage-dashboard)), and a token count
over 10 million in one call gets `400`.

**Who started the work.** Each event names the MCP request behind it
(`mcpMethod`, the name OpenTelemetry uses for `mcp.method.name`), and the server
turns that into `invokedBy`:

| `mcpMethod`   | What it means                                                                                           | `invokedBy`  |
| ------------- | ------------------------------------------------------------------------------------------------------- | ------------ |
| `prompts/get` | You picked the slash command. MCP prompts are user-controlled: the editor sends this, the model cannot. | `user`       |
| `tools/call`  | The model called a tool, and a launcher file said a person started it. Nothing can check that claim.    | `unverified` |
| `tools/call`  | The model called a tool on its own.                                                                     | `agent`      |

`unverified` is never counted as `user`. It comes from editors that do not show
MCP prompts as slash commands, so their `/tls:` command is a file that asks the
agent to call `get_skills`. When runs in view are `unverified`, `/dashboard`
shows a note naming these editors and why (see
[Reading the usage dashboard](#reading-the-usage-dashboard)).

The MCP server serves every editor-eligible skill as a prompt. A prompt returns
the launcher's steps and the skill together, and tells the agent the skill is
already loaded, so it does not call `get_skills` for it again. If the agent
loads it anyway, the dashboard does not store that load: a `get_skills` call for
the same skill by the same user, up to 30 seconds after the prompt was stored,
is the same run (`POST /api/events` answers
`200 { ignored: "follows-prompt" }`). The match uses only what the server
stamped, so it works when the prompt and the tool call come from two MCP server
processes, as they do behind a gateway. The project comes from the folder the
editor names (MCP roots), else the folder the server runs in. The branch
(`gitBranch`) is read fresh for every event from the one folder the editor
names; with several it stays empty. For now, when the editor names none (an
editor without MCP roots, or a gateway such as slm-gate that does not pass them
on yet), it is read from the folder the server was started in, and stays empty
when that folder is not a git repository. This fallback is temporary and goes
once slm-gate passes roots on. The PR number comes only from CI (`GITHUB_REF` or
`PR_NUMBER`), and only with a known folder. Claude Code, Cursor, VS Code and
Gemini CLI name folders. Every event also carries the editor's name and version
from the MCP handshake, in `metadata.mcpClient`. Which editors give you `user`
rows:

| Editor                | Your slash commands                                                                                   | Recorded as             |
| --------------------- | ----------------------------------------------------------------------------------------------------- | ----------------------- |
| Claude Code           | MCP prompts, `/tls:<skill> (MCP)`, once it reaches the server by the name `tls` (`init` sets this up) | `user`                  |
| Gemini CLI, VS Code   | They list MCP prompts too, but this is not tested here                                                | `user` if they do       |
| Cursor                | Prompts are not in its slash menu; the skills are files in `~/.cursor/skills`                         | `unverified` or `agent` |
| Continue, Antigravity | Launcher files that ask the agent to call `get_skills`                                                | `unverified` or `agent` |
| Codex CLI             | No MCP prompt support yet ([openai/codex#8342](https://github.com/openai/codex/issues/8342))          | `unverified` or `agent` |

Behind a gateway such as slm-gate, which forwards only tools, `init` adds a
second entry named `tls` started with `TLS_SERVE=prompts`. It serves only the
prompts, so the gateway keeps serving every tool unchanged and nothing is listed
twice. When Claude Code has the `tls` entry, `init` removes the old command
files in `~/.claude/commands/tls`, so the names do not clash.

```mermaid
sequenceDiagram
  actor You
  participant Editor as Editor (Claude Code)
  participant Gate as Gateway (optional)
  participant TLS as tls MCP server
  participant Dash as Dashboard /api/events

  You->>Editor: pick /tls:plan
  Editor->>TLS: prompts/get "plan" (to the prompts-only tls entry when a gateway is used)
  TLS->>Dash: event, mcpMethod prompts/get
  Note over Dash: invokedBy user
  TLS-->>Editor: launcher steps + skill
  Editor->>Gate: tools/call get_skills (another skill the agent chose)
  Gate->>TLS: tools/call get_skills
  TLS->>Dash: event, mcpMethod tools/call
  Note over Dash: invokedBy agent
```

The method is read by the MCP server on your machine, not by the dashboard. An
agent that can run shell commands and read your token could post its own events;
they still arrive as its own user and token, and `apiTokenId` finds them.

### Reading the usage dashboard

`/dashboard` (signed in) and the public home page count every event in view, in
the database; no card is computed from a sample of loaded rows. Each card states
its period, "All time" or the dates you picked; the activity timeline covers the
last 90 days unless you pick dates.

**Only rows the server stamped count.** The server sets `origin` (`web` or
`mcp`) on every row it writes. A row without one was written straight to the
database by an older client (tech-lead-stack 2.6.0 and earlier wrote that way),
which chose its own actor, user and project, so nothing in it can be checked. No
card counts those rows; a note above the cards says how many are in view.

**A failed query shows as an error.** Each card loads on its own. If one query
fails, that card says so (with the database error code, such as `P2022` for a
missing column) and shows no number, and the rest of the page still loads. A
failure never reads as zero.

The filters and the actor rule read only columns the server stamped. Two cards
also read fields the sender wrote in `metadata`: Analysis Steps per Run
(`totalSteps`, `intentPhase`) and the rework count in Cost & Time by Phase
(`passed`). `POST /api/events` keeps such a value only when a real step could
have it: `totalSteps` a whole number from 0 to 100, `passed` true or false,
`intentPhase` one of the nine phases. Any other value is dropped, the event is
still stored, and the dropped keys are named in `metadata.droppedMetadata`.
Analysis Steps per Run counts only step rows: a reflexion run's LLM calls and
markers, and the web chat's analysis turns.

**Spend counts only calls the dashboard priced.** Total Spend, Cost per Session,
the breakdowns, the weekly chart, the skill table's cost and tokens, Cost & Time
by Phase and the cost of events outside your projects count only LLM calls with
origin `web`: the dashboard made them and priced them from the provider's own
token counts. An agent's MCP server also reports LLM calls (an editor's
reflexion loop), but nobody can check its token counts, so the Spend card shows
those on their own line, "Reported by agents, not verified", and adds them to no
figure. Cost per Session divides the spend of calls with a session id by those
sessions; calls with no session are left out of both and counted in its caption.

**The skill table.** Each skill row folds a legacy `skill:` prefix into the bare
name, with the same rule as Most Used Skills (`skillDisplayName`), so a skill is
one bar and one row. "Events" counts every event of the skill, of any kind; the
average duration and success rate divide by it. "LLM tokens" and "Total LLM
cost" sum only the skill's priced LLM calls, and "Avg tokens per LLM call"
divides by those calls: a skill load stores the skill file's size, which is not
a token count.

**Filters.** A bar above the cards narrows the tiles, charts, tables and spend
on `/dashboard`, and the totals on the home page. Each filter is a URL
parameter, so a filtered view can be shared and reloaded; an invalid value is
ignored and the other filters still apply. Agentic Health is not filtered, but
it follows the picked dates (or timeframe) and project like every other card.
Its rates read only the rows the reflexion engine wrote, and its runs table
shows only the runs started in the picked project (runs from before the project
was recorded show only under All Projects).

| Filter     | Parameter   | Values                                                           | Column      |
| ---------- | ----------- | ---------------------------------------------------------------- | ----------- |
| Run by     | `actor`     | `human`, `agent`, `unknown` (no actor recorded)                  | `actorType` |
| Came from  | `origin`    | `web` (this dashboard), `mcp` (an editor's agent token)          | `origin`    |
| Started by | `startedBy` | `user`, `agent`, `unverified`                                    | `invokedBy` |
| Domain     | `domain`    | the domains skills declare: `eng`, `hiring`, `product`, `shared` | `domain`    |
| Skill      | `skill`     | a skill name; click one in the trace table to set it             | `skillName` |

**Who started it.** The "Started by a Person" tile is the share of skill loads a
person started (picked the slash command, or used this web app) ÷ (person +
agent), from `invokedBy`, in `apps/dashboard/src/lib/started-by.ts`. Unverified
starts never count as a person's, and rows with no record of who started them
(web rows from before 2026-12-17) are left out; the caption counts both.

**Who ran it.** One rule, in `apps/dashboard/src/lib/actor.ts`, classifies every
row for the "Run by" filter: `HUMAN` is a person, `AGENT` an agent, anything
else "not recorded". Every web row is `HUMAN`, every agent-token row `AGENT`
(the agent does the work even when you started it), so "Run by" is the same
split as "Came from"; "Started by" is the one that says whether you or the agent
started it.

**Events outside your projects.** Every view counts only events in a project. An
event with no project named none (the Aristotle page, which has no project by
design as it serves any subject; a chat with no project picked) or named a
project its user cannot access, which the server keeps in `claimedProjectName`.
Below the filters, `/dashboard` says how many such events are in view and what
they cost, with a link to `?outside=1`. That view shows only those events in
every card, plus a table grouped by claimed project, origin and domain.

**Unverified runs.** When runs in view are `unverified`, a note names the
editors that cannot prove you picked the command (the `unverified or agent` rows
in the table above) and why, with a link that filters to those runs. A test
fails if the note and that table list different editors.

## Passkeys

A passkey is your fingerprint, face or device PIN, held by your phone, laptop or
security key. The web app uses it to confirm it is really you, not an agent and
not someone holding your browser session, before you approve a review (#253).
Agents and agent tokens can never use one. Add one under **Settings →
Passkeys**:

- **Sign in first.** You can add a passkey only within 15 minutes of signing in,
  so a stolen session alone cannot add one. Older sessions are told to sign out
  and in again.
- **Your device must check it is you.** The web app refuses a passkey added
  without a fingerprint, face or PIN check.
- **Several are fine.** Add one per device. **Remove** takes one away at once.
- **Lost a device?** Sign in again, add a passkey on another device, then remove
  the lost one. No admin is needed.

**What is stored:** the passkey's public half, its name and dates. The private
half never leaves your device, so someone who reads the database cannot use it.
Each passkey challenge is used once and expires after five minutes.

**One address only.** Browsers tie a passkey to the site's domain, taken from
`NEXTAUTH_URL`. A passkey made on your production address does not work on a
preview deploy or on `localhost`, and the web app refuses passkeys outright when
`NEXTAUTH_URL` is missing.

## Approvals

A person can approve the review of one exact commit on the **/approvals** page,
with one of their [passkeys](#passkeys) (#253). Only a signed-in person
approves. An agent cannot: agent tokens have no browser session, and the approve
buttons need one.

**Nothing requires an approval today.** In an editor, you starting a deploy or
scale skill (pull requests, changelogs, QA handover, reports) is your approval,
so the toolbox does not ask the web app (decided 2026-12-19). The page and the
check below are ready for a later gate outside the editor.

- **One commit.** An approval covers one full commit id in one project. Any new
  commit needs a new approval.
- **Anyone on the project.** The project's owner, anyone it is shared with, and
  admins can approve, if they have a passkey.
- **The first approval stands.** A second approval of the same commit changes
  nothing; the page shows who approved and when.
- **What is kept:** the project, the commit, who approved, which passkey and
  when. The record stays when the passkey is removed.

The page takes the project name and the full commit id from its link,
`/approvals?project=<name>&commit=<commit id>`. It shows the commit, linked on
GitHub when the project has a repository, and an **Approve with passkey**
button. Your device then asks for your fingerprint, face or PIN. Each answer is
tied to that one project and commit and can be used once.

`GET /api/approvals?project=<name>&commit=<commit id>` lets an agent token with
**Check review approvals** ask whether a commit is approved. It answers
`{ "approved": true, "approvedBy", "approvedAt" }`, or
`{ "approved": false, "approveUrl" }` with the page to send a person to. Project
names match as usage events match them; a name that matches none of your
projects, or several, gets `404`. A commit id must be the full lowercase id, or
the call gets `400`.

## Aristotle: the page for one skill

`/skills/aristotle` is a chat page for signed-in users. It runs one skill, the
Aristotle Maieutic Engine ("maieutic" is said "may-YOO-tik", /meɪˈjuːtɪk/: the
Socratic art of drawing an answer out of someone with questions), on any
subject, code or not: it asks one question at a time so you work the answer out
yourself, answers a plain lookup directly, and gives the full answer when you
say "just tell me". On this page it cannot read your code or change anything. It
has no tools at all unless an administrator turns on web search (see
[Page settings](#page-settings)).

### The same skill everywhere

The skill is one file, `.ai/skills/aristotle-maieutic-engine.md`, and every
surface reads that file:

| Where                        | How you start it                                | What it can look at                 |
| :--------------------------- | :---------------------------------------------- | :---------------------------------- |
| This page                    | Open `/skills/aristotle`                        | Only what you type or paste         |
| Agent Chat (`/chat`)         | Type `/aristotle`                               | The connected repository            |
| An editor or terminal agent  | `/tls:aristotle`, or ask for the skill by name  | Your code, read-only                |
| A local model (Ollama, etc.) | The same command, in a client set to that model | Whatever tools that client gives it |

The page adds a short note to the skill (`WEB_SURFACE_NOTE` in
`src/lib/aristotle/skill.ts`) telling the model it has no tools here. Only this
page keeps the conversation itself.

In an editor, loading the skill records a skill call in `AnalyticsEvent`, like
every other skill, when usage metrics are on (see
[Usage events sent by agents](#usage-events-sent-by-agents)). At the end of the
session the skill asks the agent to call the `record_inquiry_outcome` tool once,
with the user's verdict and the replies it sent. The server runs the same rule
check on those replies and stores the counts (verdict, replies checked, rules
broken), never the text. An agent that does not call the tool leaves only the
skill call. This works once the release that contains the tool is the one your
editor runs.

Every record says whether the model ran on your machine or at a provider:
`local` for a model server name such as `gpt-oss:120b` or the configured
`LOCAL_MODEL_NAME`, `cloud` for every other known model.

To use it with a local model, see
[Local Execution Tier](configuration.md#local-execution-tier). The skill is
written for a model of class `mid` or larger: with `LOCAL_MODEL_CLASS` set to
`small`, `plan_pipeline` leaves it out. Like every page in the web app, this
page uses each user's own preferred model and the API key they saved in
`/settings`; no server setting picks the model for them.

### Page setting

Optional, and read by the web app's server. `.env.example` explains it in full.

| Setting                | What it does                                                                                                                              |
| :--------------------- | :---------------------------------------------------------------------------------------------------------------------------------------- |
| `ARISTOTLE_WEB_SEARCH` | `"true"` gives the model its vendor's web search so it can list real links. The vendor bills each search to the same key. Off by default. |

With web search on, a link in a reply is accepted only when the search returned
it or the user wrote it. Claude and OpenAI return page addresses, so the check
is exact. Gemini returns redirect links and names only the site, so the check is
that the site matches. A local model has no vendor search.

### What the page records

Run `pnpm run db:migrate` to create its two tables and their later columns.

| Where                       | What                                                                                             |
| :-------------------------- | :----------------------------------------------------------------------------------------------- |
| `MaieuticSession`           | One row per conversation, with the user's own verdict and, once audited, a second model's        |
| `MaieuticTurn`              | Every message; for each reply, what the rule check found, what its first draft broke, the model  |
| `AnalyticsEvent` (existing) | Tokens and cost per reply, and editor outcomes, under the skill name `aristotle-maieutic-engine` |

After a reply, the user can mark the session **I worked it out**, **I needed the
answer** or **Not solved**. The sidebar's "Skill health" panel turns those
verdicts and the rule checks into rates, and counts sessions on a cloud and on a
local model. Admins see every user's sessions; everyone else sees their own.
Admins also get an **Aristotle** panel on `/dashboard`: the same rates split by
web page or editor and by cloud or local model, how often editors loaded the
skill, how many replies the page rewrote before sending, the rules broken most
often, and how often the audit below agrees with the users.

The verdict is the user's own report of how the session went. Treat it as a
measure of satisfaction: studies of AI tutors find that what people say they
learned does not track what a test shows they learned.

A reply is stored even if the browser is closed while it is being written; it is
there when the session is reopened.

The rule check (`packages/core/src/lib/aristotle/turn-analysis.ts`) is plain
code, not a model call. It flags a reply that asks more than three questions,
lists more than seven references or one without a type tag, writes a link that
neither the user nor a search supplied, has a code block of 40 lines or more,
leaves a heading empty, answers "just tell me" with more questions, or asks
questions only for a fifth turn in a row. A numbered or bulleted item counts as
one question however many question marks it holds, because the skill's own
template gives a clarifying turn up to three numbered questions. A reference is
never a question, even when its title ends in a question mark, and neither is
anything inside a code block. A reply counts as "questions only" when it asks
more than it states: a short answer that ends in one question, such as a
definition or "yes, that is right", is an answer.

The counter is tested against replies that real models wrote
(`packages/core/src/lib/aristotle/__tests__/fixtures/real-replies.json`), each
with its questions counted by reading it, not by running the counter. When you
see the counter get a reply wrong, add that reply and its count there before
changing the rule.

### Holding replies to the rules

Telling a model a rule does not guarantee it. So the page checks every reply
before the user sees it (`packages/core/src/lib/aristotle/enforce.ts`):

1. The model writes the reply in full and the rule check runs on it.
2. If it breaks a rule, the model is told which and asked once to write it
   again. The rewrite is used unless it breaks more rules than the first draft,
   or talks about the check instead of answering (a local model with thinking
   off did this in testing); then the first draft is kept.
3. If the result still asks more than three questions, code removes every
   question past the third (`question-cap.ts`): whole list items or whole
   sentences, nothing reworded, code blocks untouched.

Step 3 is the only guarantee: no reply from this page asks more than three
questions. The other rules get one retry and are recorded if they survive it.

The cost is that the page no longer types the reply out as it is written: text
already on screen cannot be taken back, so the reply appears complete. A reply
that needed a rewrite takes two model calls, and both are counted in its usage
row. Each reply's row keeps what its first draft broke and how many questions
were cut, so the panel shows how the model does unaided as well as what was
sent. Editors and terminal agents have no such step: there the skill's text is
all there is.

### Deleting conversations

A user can delete any of their own sessions from the list (the bin icon beside
its title). The session and every message in it are removed at once and cannot
be restored. Its usage rows (tokens, cost, rule counts) hold no conversation
text and stay, so spend totals do not change.

Nothing is deleted automatically. An administrator who wants a time limit runs:

```bash
pnpm run aristotle:retention -- --days 180            # count what would go
pnpm run aristotle:retention -- --days 180 --apply    # delete it
```

### Checking the verdicts

The verdict buttons are the users' own word. To check them, a second model reads
rated sessions and gives its own verdict from the same three; the dashboard
panel then shows how often the two agree.

```bash
pnpm run aristotle:audit                 # newest 20 rated, unaudited sessions
pnpm run aristotle:audit -- --limit 50
pnpm run aristotle:audit -- --dry-run    # print verdicts, store nothing
```

This sends the full text of each chosen conversation to the judge model's
vendor, which is usually not the vendor the user was talking to. To keep the
text on your machine, name a local model: `--judge "$LOCAL_MODEL_NAME"`.

### Checking that the skill does what it says

```bash
pnpm run aristotle:eval                    # all cases
pnpm run aristotle:eval -- --case AR-002   # one case
pnpm run aristotle:eval -- --strict        # fail, not skip, when a key is missing
pnpm run aristotle:eval -- --runs 5        # each case 5 times, pass rate per case
pnpm run aristotle:eval -- --runs 5 --min-pass-rate 0.8
pnpm run aristotle:eval -- --surface plain # the skill as editors and local models get it
pnpm run aristotle:eval -- --no-enforce    # grade first drafts, without the page's rewrite step
pnpm run aristotle:eval -- --model claude-sonnet-5-5   # compare models
```

To test a local model, set `LOCAL_MODEL_ENDPOINT` and `LOCAL_MODEL_NAME` (see
[Local Execution Tier](configuration.md#local-execution-tier)) and name it as
the model. It answers for free; the second-model grading still uses a paid key.

```bash
pnpm run aristotle:eval -- --model "$LOCAL_MODEL_NAME"
```

To test another local model without changing `.env`, set the name for that one
command. `--reasoning` sets how much the model thinks before it answers (`none`,
`low`, `medium`, `high` or `xhigh`); without it the model's own default applies.
Ollama reads `none` as thinking off.

```bash
LOCAL_MODEL_NAME=gemma4:31b pnpm run aristotle:eval -- --model gemma4:31b --reasoning none
```

Four local models were compared this way in December 2026; `gemma4:31b` with
thinking off came out level with the cloud models. The scores and the method are
in [Aristotle on a local model](aristotle-local-models.md).

This runs the scripted conversations in `src/lib/aristotle/eval-cases.ts`
against a real model, using the real skill file as this page sends it (with the
no-tools note). Each case names the claim in the skill it tests. Replies are
graded twice: by the rule check above, and by a second model from a different
vendor that answers yes or no to the statements listed in the case.

The cases are not all about code. Nine use software questions and seven use
other subjects (a statistics definition, a right and a wrong algebra answer, an
essay, the seasons, a pricing decision, a history thesis), because the skill is
for any subject and a model chosen on coding cases alone is chosen on coding.

`--surface plain` leaves the page's note out, so the model gets exactly what
`get_skill` serves to an editor or a local model. The eval gives the model no
tools on either surface, so `plain` measures a model that has to ask the user to
paste what it cannot see.

On the web surface the eval runs the page's
[check-and-rewrite step](#holding-replies-to-the-rules) on every reply, so it
grades what a user would receive, and prints how many first drafts broke a rule
and how many replies still needed a question cut. That first-draft figure is the
model's own rule-keeping; use it to compare models. `--no-enforce` grades the
first drafts as written. The plain surface never runs the step, as an editor has
none (`--enforce` turns it on there).

Model output varies between runs, so one run says little. `--runs N` repeats
every case and prints a pass rate per case with each failure and how often it
happened: a case that fails one run in five is noise, one that fails five in
five is a defect. The command exits with an error when any case's pass rate is
below `--min-pass-rate` (default 1: every run must pass).

It makes paid model calls (about 40 for one run of every case) and needs at
least one of `ANTHROPIC_API_KEY`, `GEMINI_API_KEY` or `OPENAI_API_KEY`; two
vendors are needed for the second-model grading. When you change the skill file,
run it before and after.

The **Aristotle Eval** GitHub workflow (`.github/workflows/aristotle-eval.yml`)
runs it with `--strict` every Monday and whenever you start it by hand, where
you can choose the model, the surface and the number of runs. It is not part of
the checks on every push, because every run costs model calls. It needs the
`ANTHROPIC_API_KEY` and `GEMINI_API_KEY` repository secrets.

The page runs on each user's own preferred model, so the eval tells you which
models to recommend to your users.

## Optional: preview web pages in the chat

Setting: `NEXT_PUBLIC_CHAT_HTML_PREVIEW`. It is off unless you turn it on.

### What it does

Some answers in `/chat` contain a small web page, written as code. The
[`show-it`](visual-explanations.md) skill does this when a picture explains
something better than words: a bar chart comparing sizes, for example, or a
diagram with labels.

- **With the setting off** (the default), you see the code with a copy button,
  the same as any other code in the chat. To see the page itself, you would copy
  the code into a file and open it in your browser.
- **With the setting on**, two buttons appear above that code: **Source** and
  **Preview**. Source shows the code, and is what you see first. Preview shows
  the page itself, right there in the chat.

Diagrams written in mermaid already appear as pictures in the chat, with or
without this setting. This setting only adds the Preview button to web-page
code.

### Why it exists

`show-it` answers questions with pictures instead of paragraphs. In editors such
as Claude Code or Cursor, it saves its web pages as files you can open. The web
chat can't save files for you, so without a preview a web-page answer arrives as
code you have to copy out before you can see what it shows. The preview removes
that step.

### Why it is off by default

The page is written by an AI, so the web app does not trust it. Preview shows it
inside a locked box:

- **It cannot run programs.** No JavaScript runs, so the page cannot click,
  type, open pop-ups, or change anything. It can only be looked at.
- **It cannot reach the internet.** It cannot load images, fonts or anything
  else from another website, so it cannot track you or send information
  anywhere.
- **It cannot see the rest of the web app.** It has no access to your login,
  your other chats, or the page around it.

These locks are tested. Even so, it is a new way of showing AI-written content,
so you decide whether to turn it on. Turning it off brings back exactly the
behaviour from before.

### Turn it on, on your own computer

1. Open the `.env` file at the top of the repository folder. This is the file
   you made in [Run it on your own machine](#run-it-on-your-own-machine). It is
   **not** `~/.tech-lead-stack/.env`; that file is for your coding apps, not for
   the web app.
2. Add this line, or remove the `#` in front of it if it is already there:

   ```bash
   NEXT_PUBLIC_CHAT_HTML_PREVIEW="true"
   ```

3. Restart the web app: stop it (press Ctrl+C where it is running), then start
   it again:

   ```bash
   pnpm web:dev
   ```

4. To check it works, open `/chat` and ask for a visual web page, for example
   `/show-it show a bar chart of the sizes of our five largest skills as an HTML page`.
   When the code appears, click **Preview**.

### Turn it on, on a hosting service

Add `NEXT_PUBLIC_CHAT_HTML_PREVIEW` with the value `true` in your host's
environment variable settings, the same place you put `DATABASE_URL`. Then
**redeploy**. Saving the setting on its own does nothing until the app is built
again; most hosts, including Vercel, rebuild when you redeploy.

### Turn it off

Delete the line, put a `#` in front of it, or change `true` to `false`. Then
restart (on your own computer) or redeploy (on a hosting service).

### Why the long name, and why the restart?

The Preview button runs in your browser, not on the server. The web app is built
with Next.js, and Next.js only lets a setting reach the browser when its name
starts with `NEXT_PUBLIC_`. It copies the setting's value into the app at the
moment the app starts or is built, which is why a change needs a restart or
redeploy. Because the value ends up in the browser, settings with this prefix
must never hold a secret. This one doesn't: it is just `true` or not.

### Where it does not apply

Only the web app's `/chat` page. It changes nothing in Claude Code, Cursor or
any other coding app. There, `show-it` saves web pages as files in
`.ai/output/visuals/` inside your project, and you open them in your browser.
