# The Web App

[← Back to the README](../README.md)

The repo provides a hosted web surface at
[https://ai-tech-lead-stack.vercel.app](https://ai-tech-lead-stack.vercel.app).
**Note:** The website/chat surface is READ-ONLY and returns a plan plus a
copy-paste IDE prompt; only the IDE/MCP surface edits code.

| Route                              | Purpose                                  |
| :--------------------------------- | :--------------------------------------- |
| `/chat`                            | Read-only advisory interface             |
| `/dashboard`                       | Agentic Health telemetry                 |
| `/reflexion`                       | Web frontend for the Reflexion loop      |
| `/skills/roles`                    | Role definitions                         |
| `/skills/solutioning`              | Collaborative solutioning interface      |
| `/skills/aristotle`                | Socratic thinking partner                |
| `/skills/new`                      | New skill scaffolding                    |
| `/feature-development/discovery`   | Phase 0 Discovery interface              |
| `/feature-development/in-progress` | Implementation tracker                   |
| `/design-review`                   | Design system and PR review interface    |
| `/onboarding`                      | Onboarding interface for new devs        |
| `/settings`                        | API keys and Agent routing configuration |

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

**Usage metrics.** The dashboard shows what the MCP server records. Both must
use the same database: an MCP server started from this clone reads the same
`.env`, so it already does.

## Hosting it yourself

Host it wherever you like: a Node.js server, a container platform, or a
serverless host such as Vercel. Whichever you pick:

1. **Use a hosted Postgres** (for example Neon, Railway or Supabase) and put its
   connection string in `DATABASE_URL`. Managed hosts need TLS settings; see
   `DATABASE_SSL_MODE` in [`.env.example`](../.env.example).
2. **Set the same variables as your `.env`** in the host's settings, with
   `NEXTAUTH_URL` changed to your public address. If you use GitHub sign-in,
   change the OAuth app's callback URL to match.
3. **Create or update the tables** from your computer, pointed at the hosted
   database. Run it again after each upgrade:

   ```bash
   DATABASE_URL="<hosted connection string>" pnpm db:migrate
   ```

4. **Build and start:**

   ```bash
   pnpm --filter @bronz3beard/tls-dashboard build
   pnpm --filter @bronz3beard/tls-dashboard start
   ```

Point every MCP server whose usage you want to see at the same `DATABASE_URL`.

## Aristotle: the page for one skill

`/skills/aristotle` is a chat page for signed-in users. It runs one skill, the
Aristotle Maieutic Engine: it asks questions so you work the answer out
yourself, and gives the direct answer when you say "just tell me". On this page
it has no tools, so it cannot read your code or change anything.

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
page keeps the session history, verdicts and rule checks described below; the
other surfaces record a skill call in `AnalyticsEvent`, like every other skill.

To use it with a local model, see
[Local Execution Tier](configuration.md#local-execution-tier). The skill is
written for a model of class `mid` or larger: with `LOCAL_MODEL_CLASS` set to
`small`, `plan_pipeline` leaves it out. This page itself does not use a local
model; it uses the API keys saved in `/settings`.

### What the page records

Run `pnpm run db:migrate` once to create its two tables.

| Where                       | What                                                                        |
| :-------------------------- | :-------------------------------------------------------------------------- |
| `MaieuticSession`           | One row per conversation, with the user's own verdict on how it went        |
| `MaieuticTurn`              | Every message, plus what a rule check found in each reply                   |
| `AnalyticsEvent` (existing) | Tokens and cost per reply, under the skill name `aristotle-maieutic-engine` |

After a reply, the user can mark the session **I worked it out**, **I needed the
answer** or **Not solved**. The sidebar's "Skill health" panel turns those
verdicts and the rule checks into rates. Admins see every user's sessions;
everyone else sees their own.

The rule check (`src/lib/aristotle/turn-analysis.ts`) is plain code, not a model
call. It flags a reply that asks more than three questions, lists more than
seven references or one without a type tag, writes a link the user did not
supply, has a code block of 40 lines or more, leaves a heading empty, answers
"just tell me" with more questions, or asks questions only for a fifth turn in a
row.

### Checking that the skill does what it says

```bash
pnpm run aristotle:eval                    # all cases
pnpm run aristotle:eval -- --case AR-002   # one case
pnpm run aristotle:eval -- --strict        # fail, not skip, when a key is missing
```

To test a local model, set `LOCAL_MODEL_ENDPOINT` and `LOCAL_MODEL_NAME` (see
[Local Execution Tier](configuration.md#local-execution-tier)) and name it as
the model. It answers for free; the second-model grading still uses a paid key.

```bash
pnpm run aristotle:eval -- --model "$LOCAL_MODEL_NAME"
```

This runs the scripted conversations in `src/lib/aristotle/eval-cases.ts`
against a real model, using the real skill file as this page sends it (with the
no-tools note). Each case names the claim in the skill it tests. Replies are
graded twice: by the rule check above, and by a second model from a different
vendor that answers yes or no to the statements listed in the case. The command
exits with an error when any case fails.

It makes paid model calls (about 25 for a full run) and needs at least one of
`ANTHROPIC_API_KEY`, `GEMINI_API_KEY` or `OPENAI_API_KEY`; two vendors are
needed for the second-model grading. Model output varies between runs, so a case
can pass once and fail the next time: read a single failure as a prompt to look,
and a repeated one as a defect. When you change the skill file, run it before
and after.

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
