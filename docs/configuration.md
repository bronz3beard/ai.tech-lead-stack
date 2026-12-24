# Configuration

[← Back to the README](../README.md)

## 🤖 AI Model Routing & Precedence

Model choices for AI responsibilities (`planner`, `implementer`, `auditor`,
`adjudicator`) are configured in the web app at `/lab/settings`: your own models
under **Orchestrator Defaults**, and each project's under **Project Models**.
That page is part of the lab, so it needs `LAB=on` (see [Web app](web-app.md)).

- **The web app uses only the signed-in user's own settings.** Every model call
  in the web app uses the API keys that user saved in `/lab/settings` and the
  models they or their project chose: `Project.settings.modelRouting` →
  `User.settings.modelRouting` → the legacy `requirementsModel`/`auditModel`
  preferences → `System Default`. Server environment variables never change the
  model, never supply a key and never redirect the call. A missing key shows "No
  <vendor> API key saved. Add yours in Lab settings."
- **Local runs** (the MCP server, the CLI and the scripts) use only your local
  settings and never read the database, so the settings saved in the web app do
  not apply to them. `MODEL_*` variables (and their legacy names
  `REFLEXION_CREATOR_MODEL`, `REQUIREMENTS_DEVELOPMENT_MODEL`,
  `REFLEXION_CRITIC_MODEL`, `CODE_AUDIT_MODEL`, `REFLEXION_ADJUDICATOR_MODEL`)
  choose the models, else `System Default`, and the `*_API_KEY` variables supply
  the keys. The MCP server and the reflexion command read them from three
  places, and the first place that names a setting wins: the environment they
  are started in (for the server, the `env` block of its entry in your editor's
  MCP settings), then the `.env` of the toolbox folder, then
  `~/.tech-lead-stack/.env`. The environment always wins: a file never replaces
  a setting that is there, also not one set to an empty value, and
  `DOTENV_OVERRIDE` and `DOTENV_CONFIG_OVERRIDE` are not read. In the GitHub
  issue runner the command reads the workflow's settings only. The toolbox
  folder is the clone the program runs from, or the folder
  `TECH_LEAD_STACK_ROOT` names in the environment by its full path; never the
  folder you start it in, and never `REPO_ROOT`. A relative
  `TECH_LEAD_STACK_ROOT`, or one with no folder at that path, is ignored, and
  the program says so once on stderr. An empty one counts as not set. A toolbox
  installed as a package in a project's `node_modules` has no toolbox folder.
  Your project's `.env` belongs to your app and is never read as settings, even
  in a project linked with `install.sh --link`. When no toolbox folder is found,
  the program says so once on stderr and reads only the environment and
  `~/.tech-lead-stack/.env`.
- **The model for each role, local runs only.** Each takes a model id from any
  vendor you have a key for (or `vendor/model`, below); an unset one uses the
  built-in default.
  - `MODEL_PLANNER`: writes the plan, the drafting side of the reflexion loop.
    Older names: `REFLEXION_CREATOR_MODEL`, `REQUIREMENTS_DEVELOPMENT_MODEL`.
  - `MODEL_AUDITOR`: grades each draft, the critic of the loop. It must be a
    different model from the planner, so the writer never grades its own work.
    Older names: `REFLEXION_CRITIC_MODEL`, `CODE_AUDIT_MODEL`.
  - `MODEL_ADJUDICATOR`: gives the final verdict on the loop's last draft. Older
    name: `REFLEXION_ADJUDICATOR_MODEL`.
  - `MODEL_IMPLEMENTER`: the model that writes code. No local command reads it
    yet.
- **Any other vendor, local runs only.** For a vendor with an OpenAI-compatible
  API, write the model as `vendor/model`, for example
  `MODEL_PLANNER="mistral/mistral-large-latest"`. The vendor name in capitals
  starts two settings, read from those same places: `MISTRAL_BASE_URL` (the
  vendor's API address) and `MISTRAL_API_KEY`. A `-` in the name becomes `_`.
  The web app does not accept these ids. The vendor name starts with a letter
  and holds only letters, digits and `-`. The names `anthropic`, `openai`,
  `google`, `gemini`, `jules`, `local`, `claude`, `gpt`, `chatgpt` and `o1` to
  `o9` are taken, in any letter case: the run stops and tells you to write the
  full model id with no prefix (`claude-sonnet-5-5`, not
  `anthropic/claude-sonnet-5-5` or `claude/claude-sonnet-5-5`). `models` is not
  a vendor name either: `models/gemini-...` stays a Google id. Any other valid
  name before the `/` is the vendor, even one that starts like a known model
  family: `omniroute/llama-3` goes to `OMNIROUTE_BASE_URL`, not to OpenAI. An id
  with a `/` and a name that is not valid (`claude_proxy/x`) is refused.

## Local Execution Tier

The `local` tier uses a model you run on your own computer with Ollama, LM
Studio or any other server that speaks the OpenAI API. Nothing leaves your
machine, and no API key or subscription is needed.

### Set it up

1. Download the model and start the server. With Ollama:

   ```bash
   ollama pull gpt-oss:120b
   ollama serve          # or open the Ollama app
   ```

2. Add three lines to your settings file: the `.env` at the top of the
   repository if you cloned it, or `~/.tech-lead-stack/.env` if you installed
   with `npx`. None of them is a secret. This example is Ollama serving
   `gpt-oss:120b`:

   ```bash
   LOCAL_MODEL_ENDPOINT="http://localhost:11434/v1"
   LOCAL_MODEL_NAME="gpt-oss:120b"
   LOCAL_MODEL_CLASS="large"
   ```

3. Check it. `doctor` should report "Offline tier (local): ready":

   ```bash
   curl http://localhost:11434/v1/models
   npx -y tech-lead-stack@latest doctor
   ```

4. Restart your editor or terminal agent so the MCP server reads the new lines.

### What each setting means

| Setting                       | What to put                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| :---------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `LOCAL_MODEL_ENDPOINT`        | The server's OpenAI-compatible address, ending in `/v1`. Ollama: `http://localhost:11434/v1`. LM Studio: `http://localhost:1234/v1`.                                                                                                                                                                                                                                                                                                                                             |
| `LOCAL_MODEL_NAME`            | The model's exact name, tag included, as the server lists it (`ollama list`). It must match character for character: a name starting with `gpt`, `claude` or `gemini` that does not match is sent to that company's cloud API instead, and one with a `/` in it that does not match is refused when the part before the `/` is a model family (`gpt/local`) or a vendor the toolbox already knows (`openai/local`); any other vendor name is read as a vendor (`mistral/local`). |
| `LOCAL_MODEL_CLASS`           | Optional. `small` (under 10B parameters, e.g. `qwen2.5-coder:7b`), `mid` (10B to 35B, e.g. `qwen2.5-coder:32b`) or `large` (over 35B, e.g. `gpt-oss:120b`, `llama3.1:70b`). Any other value, such as `medium`, is an error from `plan_pipeline`.                                                                                                                                                                                                                                 |
| `LOCAL_SKILL_CLASS_OVERRIDES` | Optional. Your own floor for chosen skills, as `skill=class` pairs: `pr-automator=small,planning-expert=mid`. It replaces the shipped `minModelClass` on this machine only, and does nothing while `LOCAL_MODEL_CLASS` is unset. A mistake is an error from `plan_pipeline`. See [Which skills fit your local model](local-model-fit.md#change-it-for-you-only-local_skill_class_overrides).                                                                                     |
| `REFLEXION_MAX_WALLCLOCK_MS`  | Optional. Time limit in milliseconds for one local reflexion run. No limit when unset.                                                                                                                                                                                                                                                                                                                                                                                           |

### What uses them

- **The local reflexion loop and dev team** (`reflexion-loop-local`,
  `dev-team-local`) call the model directly at `LOCAL_MODEL_ENDPOINT`.
- **`plan_pipeline`** leaves out skills that need a bigger model than
  `LOCAL_MODEL_CLASS`. Each skill declares its smallest class as `minModelClass`
  in its file: `ask` works on `small`, `aristotle-maieutic-engine` ("maieutic"
  is said "may-YOO-tik") needs `mid`. With `LOCAL_MODEL_CLASS` unset, nothing is
  left out. **The shipped floors are estimates, not measurements, so check them
  against the models you can run and change the ones that are wrong.** A skill
  you run by name is never blocked by its floor. See
  [Which skills fit your local model](local-model-fit.md).
- **`pnpm run aristotle:eval -- --model "$LOCAL_MODEL_NAME"`** grades the
  Aristotle skill on your model. Add `--surface plain` to grade the skill as an
  editor or a local model receives it. See [the web app guide](web-app.md), and
  [Aristotle on a local model](aristotle-local-models.md) for which local model
  to pick and why.

Usage records say where a model ran. A name the local server would list
(`name:tag`, such as `gpt-oss:120b`) and the configured `LOCAL_MODEL_NAME` are
recorded as `local`; every other known model as `cloud`. The dashboard's
Aristotle panel shows the two apart.

### What they do not do

They do not switch your editor or terminal agent to the local model. Choose the
model in that app (for example Continue, Cline, or an agent started against
Ollama). Every skill whose `targets` include `local` then runs on it the usual
way: `/tls:ask` or `/tls:aristotle` in Claude Code, or by asking for the skill
by name in other apps.

Apart from the Aristotle page described above, the web app does not read these
settings. Its pages use the API keys saved in `/lab/settings` (see the first
section above).

## Local usage log

Off unless you turn it on. Each line records one skill you used: its name, the
time, how it was started (`prompts/get` for a command you picked, `tools/call`
for an agent's `get_skills` call), whether it loaded, how long that took, and
your editor's name. It never holds the skill text, your prompts, tool arguments
or keys, and the toolbox never sends it anywhere. A failed write is reported on
stderr and never slows the reply.

- `TLS_USAGE_LOG`: `"1"` turns it on (`tech-lead-stack init --usage-log` sets
  it, or init asks).
- `TLS_USAGE_LOG_PROJECT`: `"1"` also records the project's name.
- `TLS_USAGE_LOG_FILE`: the log file. Default `~/.tech-lead-stack/usage.jsonl`.
  Over 5 MB the log moves to `usage.1.jsonl` (replacing an older one) and a new
  one starts.

The log is the first of three levels of usage metrics, each its own choice:
[Usage metrics](usage-metrics.md).

## Handovers and resuming work

- `TLS_HANDOVER_STORE`: (Optional) The absolute path of your local clone of the
  private handover repository. The `continuity` command and the
  `project-status`, `project-resume`, `handover-prepare` and `handover-resume`
  skills keep one record per work item there, so your projects stay clean. Put
  it in `~/.tech-lead-stack/.env`, or pass `--store <path>`. It must be its own
  git repository, outside every project and never under a `.ai` folder. A cloud
  agent sets it to wherever it cloned the handover repository. Setup and rules:
  [Handovers and resuming work](handovers.md); why and when to use it:
  [questions and answers](handovers-faq.md).

## Knowledge items

- `KI_HOME`: (Optional) The folder that holds your knowledge items: short notes
  (a decision, a finding, a hand-off) that agents save with
  `create_knowledge_item` and read back in later sessions. One folder serves
  every project on this computer. Default `~/.knowledge-items`. It must be an
  absolute path; a relative one is refused with a message. Nothing needs
  knowledge items: with no folder and no items, everything works. Set it where
  you keep your other settings (`~/.tech-lead-stack/.env`, or your clone's
  `.env`). Guide: [Knowledge items](knowledge-items.md).

## Your repository

- `TLS_REPO`: (Optional) The GitHub repository that skills file issues on, such
  as the dev team's friction reports, written `owner/name` (or `host/owner/name`
  for a host other than github.com). The toolbox looks in this order: `TLS_REPO`
  in the project's own `.env`, then `TLS_REPO` in your settings
  (`~/.tech-lead-stack/.env`, or your clone's `.env`), then the project's git
  `origin` remote. With none of them, the agent asks you. It never uses the
  toolbox's own repository. `npx -y tech-lead-stack@latest repo`, run in the
  project folder, prints the one it finds (exit 1: none found; exit 2:
  `TLS_REPO` is not `owner/name`).

## Web App Settings

- `NEXT_PUBLIC_CHAT_HTML_PREVIEW`: (Optional, off unless set to `"true"`) Adds a
  **Preview** button to web-page code in the web app's `/chat`, so you can see
  the page instead of only its code. The page is shown in a locked box that
  cannot run programs or reach the internet. Set it in the `.env` at the top of
  the repository (or your host's settings), not in `~/.tech-lead-stack/.env`,
  then restart or redeploy the web app. What it is, why it exists, and how to
  turn it on and off:
  [Preview web pages in the chat](web-app.md#optional-preview-web-pages-in-the-chat).
