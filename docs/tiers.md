# Choosing a tier

[← Back to the README](../README.md)

## Tier Decision Guide

There are four tiers. The name in brackets is the one the code, telemetry and
`--tier` flag use.

- **no keys, no subscription, own computer (`local`)** ->
  `reflexion-loop-local` + `dev-team-local`; a model running on your machine
  (for example Ollama), fully offline; one lane, ceiling M, Risk-2 refused, and
  a time and token budget. Needs `LOCAL_MODEL_ENDPOINT` and `LOCAL_MODEL_NAME`:
  that one model plans, critiques and adjudicates (the `MODEL_*` settings are
  not read on this tier, and a run without the two is refused). Set
  `LOCAL_MODEL_CLASS` too, so skills that need a bigger model are left out, and
  `LOCAL_MODEL_CONTEXT_TOKENS`, so an input that looks too long for the model
  stops the run instead of being cut without a word. That check is an estimate,
  about 4 characters per token: text in scripts such as Chinese needs more
  tokens, so it can pass and still be cut (see
  [Configuration](configuration.md#local-execution-tier) for a worked Ollama
  example). The skill floors are estimates you should tune:
  [Which skills fit your local model](local-model-fit.md).
- **no keys + $20/mo (`sub-pro`)** -> `reflexion-loop-sub-pro` +
  `dev-team-sub-pro`; ceiling M; Risk-2 refused at intake and escalated if
  discovered mid-flight
- **no keys + $100/mo (`sub-max`)** -> `reflexion-loop-sub-max` +
  `dev-team-sub-max`; ceiling XL with a Tech-Lead confirmation gate
- **API keys (`byo`, bring your own)** -> `reflexion-loop` +
  `dev-team-orchestrator` (its command is `/tls:dev-team`); needs
  `ANTHROPIC_API_KEY` and `GEMINI_API_KEY`; no size ceiling

Each skill above is also a command of the same name (`/tls:<name>` in Claude
Code), except where the line names another.

One MCP tool runs the loop, `reflexion_loop`. It takes `tier: "byo"` (the
default) or `tier: "local"`. The subscription tiers run in your editor with no
API keys, so the tool refuses them and names the skill to load with
`get_skills`: `reflexion-loop-sub-pro` or `reflexion-loop-sub-max`.

The two subscription loop skills share their environment check and their three
end-state disclosures. That text lives in one internal skill,
`reflexion-loop-core`, which each of them loads with `get_skills` as its first
step. The `byo` and `local` loops share none of it and do not load it. The
dev-team tiers, except `dev-team-local`, do the same with `dev-team-core`.

> [!NOTE] **Platform facts (as of August 2026)** — verify current pricing and
> quotas with the vendor.
>
> 1. Google confirmed a $100/month AI Ultra tier at I/O 2026 at roughly 5x Pro
>    quotas, and cut the top tier from $250 to $200.
> 2. On Antigravity, all paid tiers ($20 Pro, $100 Ultra, $200 Ultra Max) run
>    THE SAME MODEL LINEUP with the same context limits. The extra cost buys
>    rate limits and weekly-cap headroom, not better model access.
> 3. Google has not published what a single AI credit buys in tokens, requests
>    or compute time. Budget by observation rather than arithmetic: individual
>    frontier-model sessions have been reported consuming a large share of a
>    monthly allowance, and multi-day lockouts occur when a quota is exhausted.
> 4. The Antigravity CLI routes through the SAME credit pool as the IDE.
>    Switching surfaces does not restore quota.
> 5. Gemini CLI stopped serving Google AI Pro, Ultra and free Gemini Code Assist
>    individual users on 18 June 2026. The consumer replacement is Antigravity
>    CLI (agy). Enterprise Gemini Code Assist licences are the exception.

## Other vendors in the API-key loop

The API-key loop (`byo`) also takes a model from any vendor with an
OpenAI-compatible API, written as `vendor/model`. How to set one up is in
[Configuration](configuration.md).

- **Two vendors.** The `byo` loop (and `sub-max`) needs the planner and the
  critic from two vendors, so the writer is never graded by its own vendor. The
  vendor of a `vendor/model` id is the name before the `/`: `mistral/x` and
  `groq/y` are two vendors, `mistral/x` and `mistral/y` are one. A run whose
  planner and critic share a vendor is refused at the start. A `sub-pro` run
  (from the command, `--tier sub-pro`) needs two different models only. A
  `local` run uses one model for every role (see the tier list above).

- **As the critic.** The critic must return its review in a fixed structure. The
  toolbox cannot tell whether a model it does not know does that reliably, so it
  refuses such a model as the critic until you set `<PROVIDER>_CAN_CRITIQUE=1`
  (for `mistral/...` that is `MISTRAL_CAN_CRITIQUE=1`). Setting it says you
  accept that. The loop never swaps in another critic for you.
- **Its cost.** The toolbox lists a price for each model it knows. For any other
  model the loop works out a price from that list, in this order. The same model
  under another name (a vendor before it, or a date, `-latest` or a `:tag` after
  it) gets the listed price. Another model of a listed family
  (`claude-opus-...`, `gemini-...-pro`) is priced from the listed models of that
  family. A model whose name holds a size word is priced from the listed models
  of that size: small is `haiku`, `flash`, `mini`, `nano` or `lite`; mid is
  `sonnet`; large is `opus`, `ultra` or `max`. `pro` is not a size word: some
  vendors' "pro" models cost many times a mid model. Such a model is counted at
  3 times the highest listed price in its group, for each kind of token. The
  recorded cost and a cost limit use that price, so a limit is more likely to
  stop a run early than late; the real cost is likely lower. The limit is
  checked before each call: no call starts once spending has reached the limit,
  and the last call can take it past the limit. The run's result, its saved
  state, the command's summary and `reflexion_status` say which models were
  estimated, on what basis and at what price.
- **No estimate.** Three kinds of model get none: a router that picks the model
  itself (`auto`, `openrouter/auto`), a name with `fast`, `batch`, `priority`,
  `image`, `tts`, `audio`, `realtime` or `live` in it (such a model is often
  sold at a different price), and a name with no size word. The loop warns once
  that the model's cost is unknown and leaves its calls out of the cost total;
  it never counts them as $0. A cost limit cannot see that spending, so a run
  with a cost limit (`--max-cost-usd` or `REFLEXION_MAX_COST_USD` on the
  command, or `budget.maxCostUsd` in the `reflexion_loop` tool) is refused at
  the start when its planner, critic, adjudicator or one of their spare models
  (see below) has no estimate. The message says why, names the model, its job
  and the setting that chose it, and says where the limit came from. Then it
  says how to do one of three things:
  - **Change the model.** Set the setting the message names to a model with a
    listed price, for example `MODEL_PLANNER=gemini-3.8-flash`. The message
    lists the models you can use on the keys this run uses. The command and the
    tools read the setting from the same three places, and the first place that
    names it wins: the environment (for the command, the one it is started from;
    for the tools, the `env` block of the toolbox's server in your editor's MCP
    settings), then the `.env` of the toolbox folder, then
    `~/.tech-lead-stack/.env`. Restart the server after a change. In the GitHub
    issue runner the command reads the workflow's settings only, no file. When
    removing the setting works, the message says so and names what then runs:
    the role's default model and the key it needs, or the older setting that
    takes over (for example `REFLEXION_CREATOR_MODEL` after `MODEL_PLANNER`).
    Each model that would then run is checked: it has a price, its key is there,
    and it is not the model the other of planner and critic uses (on `byo`, nor
    from its vendor). A model the message offers in place of yours passes the
    same vendor check. A critic's model must also be able to review (give the
    structured review a critic must; a `vendor/model` needs
    `<VENDOR>_CAN_CRITIQUE=1`). When an older setting fails a check, the message
    says which and why, and names all the settings to remove together. When the
    default model fails too, it offers no removal.
  - **Run without a cost limit.** For a new run: on the command, leave out
    `--max-cost-usd` and unset `REFLEXION_MAX_COST_USD`; in the tool, call
    `reflexion_loop` without `budget.maxCostUsd`. A run that already has a saved
    cost limit keeps it (see below): start a new run without one.
  - **Limit tokens instead.** Start the run with `--max-tokens 200000` on the
    command or `budget.maxTotalTokens` in the tool call, and no cost limit.

  A model on your own computer (`LOCAL_MODEL_NAME`) counts as free and is never
  estimated. A limit you set in an answer when you resume a run is checked the
  same way, before anything else happens. A cost or token limit belongs to the
  run: it is saved with the run and holds for every later model call, in this
  session and after each later resume. These rules apply to each kind of limit
  (cost, tokens) on its own:
  - A resume that passes no limit gets the saved one.
  - A limit you pass on resume (`--max-cost-usd`, `REFLEXION_MAX_COST_USD`,
    `--max-tokens`) replaces the saved one, higher or lower. That is how you
    raise a limit, also for a run that stopped at one: the next resume checks
    the limits again and goes on. The `reflexion_resume` tool takes no limit, so
    there the saved one stays. A `REFLEXION_MAX_COST_USD` that is set in your
    shell counts as passed on every resume of the command, so it also replaces a
    lower saved limit.
  - An answer to a limit question sets that kind of limit only. It cannot go
    above a limit passed on the same resume: the lower of the two applies. An
    answer given through `reflexion_resume` is not capped, because that tool
    passes no limit. When the run has already spent the limit your answer set, a
    higher `--max-cost-usd` or `--max-tokens` cannot help, and the message says
    so: answer the question again with a higher value.
  - Nothing removes a saved limit. To run without one, start a new run.
  - A limit that cannot be read (`abc`, `0`, `1e3`, a flag with nothing after
    it) stops the command with an error. It never means "no limit". The
    `reflexion_loop` tool refuses a `budget` it cannot read in the same way,
    before any call or save.
  - A saved run whose state file cannot be used is an error that names the file
    and the field. It is never reported as "no state found".

  Spending is counted across all sessions of a run. While a cost or token limit
  is in force, what the run spent so far is saved with it, and each resume adds
  to that before every limit check. The command's summary and `reflexion_status`
  show that total (`Spent over all sessions of this run: …`); the other cost
  lines are about the last session. A run saved by an older version has no such
  record: its count starts at 0 on the first resume. The same holds for a run
  that gets its first cost or token limit on a resume: what the sessions before
  spent was not recorded and is not counted. Two resumes of the same run at the
  same time each start from the same saved total, and the one that saves last
  wins, so its total leaves out the other's spending: resume a run once at a
  time. `reflexion_resume` refuses a run that is still at work in the same MCP
  server; it cannot see one in another. A resume that finds the limit reached
  already makes no model call: in place of the scores and the verdict, the
  command's summary and `reflexion_resume` say what the run spent of which
  limit, and how to go on. A time limit (`--max-wallclock-ms`) is different: it
  is per session, and each resume starts its clock at 0. Without a limit the run
  goes ahead, and its result, its saved state, the command's summary and
  `reflexion_status` all name the models whose cost is unknown. Their tokens are
  still counted.

**Spare models.** When a model's API fails outright (a bad key, no quota left,
an outage), the loop tries once more with a spare model and marks the run as
degraded. Spares come only from your own setup: the planner, critic and
adjudicator models you chose, and the other models the toolbox knows on those
same keys. A spare always uses a different key from the model that failed and is
never the planner or the critic of that run; the planner's spare is never the
adjudicator either. A spare for the planner or the critic keeps the tier's rule
with the other one: on `byo` and `sub-max` it is never from the other one's
vendor, so with two vendors only, those two have no spare. A key in your `.env`
that no chosen model uses is never called. A model on your own computer
(`LOCAL_MODEL_NAME`) brings no other models with it. If nothing fits, there is
no spare and the failure is reported. These rules can leave a model with no
spare where earlier versions had one, for example when all your models are on
one key or the only other model is already another role's spare. With automatic
escalation (only with `--tier sub-max` on the command), the planner skips a
model that is the critic, the adjudicator or a spare of the run and moves to the
next one above it. It never moves back to a model that failed in the same start
or resume of the run; a resumed run starts on your configured planner model
again. When no such model is higher, the planner stays where it is: in the
default setup (Gemini planner, Claude critic) the only higher Gemini model is
the adjudicator's spare, so the planner is not moved up while it runs on Gemini.

## Architecture: Harness Independence vs. Model Separation

To choose the right tier for your environment, distinguish between these two
independent axes:

| Axis                     | Description                                                                                                                                                                                                           |
| :----------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **HARNESS INDEPENDENCE** | Does the skill run under any agent? `reflexion-loop` does NOT, because [`packages/core/scripts/reflexion-loop.ts`](../packages/core/scripts/reflexion-loop.ts) calls model endpoints directly, bypassing the harness. |
| **MODEL SEPARATION**     | Do the writer and the auditor differ? `reflexion-loop` guarantees it in code; the subscription tiers get it from the harness instead.                                                                                 |

Subscription tiers obtain model separation FROM THE HARNESS rather than from
direct API calls. Where the harness offers models from more than one vendor, L0
separation matches the API loop's guarantee. Where it does not, the tiers fall
back through L1 to L3 and DISCLOSE the level achieved. The difference is
enforcement location, not assurance level.

The real tradeoff is throughput: the subscription tiers are throughput-limited
(quota, lanes, crew ceiling, critique passes), and they cannot enforce distinct
models in code the way `validateDistinctModels` does — which is why disclosure
is mandatory.

When using subscription tiers that rely on the harness for model separation, the
orchestrator targets specific isolation levels:

| Level                    | Description                                                               |
| :----------------------- | :------------------------------------------------------------------------ |
| **L0 (Cross-Vendor)**    | Writer and reviewer run on models from different vendors.                 |
| **L1 (Cross-Family)**    | Writer and reviewer run on different model families from the same vendor. |
| **L2 (Fresh Sub-Agent)** | Same model, fresh sub-agent context.                                      |
| **L3 (Fresh Session)**   | Same model, with the work pasted into a new session.                      |

> [!NOTE] **IDE & CLI Model Selection (as of June 2026):** Consumer Google AI
> Pro/Ultra access via legacy standalone `gemini` CLI stopped on 18 June 2026.
> The active consumer CLI is Antigravity CLI (`agy`). When configuring
> cross-vendor model pairing (L0), verify available models via your agent
> harness model picker (e.g. Antigravity Agent Manager, Cursor Composer model
> dropdown, or Claude Code sub-agent configuration).
>
> The subscription tiers resolve their critic with
> `./.ai/rtk-run run resolve-critic --writer <anthropic|google|openai> --writer-model <id>`,
> which smoke-tests and walks: Gemini (`gemini` CLI with `GEMINI_API_KEY`,
> Vertex AI or enterprise Code Assist, then `agy` for consumer Google plans) ->
> `codex` (ChatGPT plan or OpenAI API key) -> Claude (a Claude Code sub-agent,
> else `claude -p` on a Claude plan or `ANTHROPIC_API_KEY`) -> another harness
> model -> same model. The writer's own vendor is skipped, and a Claude writer
> gets a different Claude model. The last rung forces `PROVISIONAL` and writes a
> STRONG `criticAdvisory` into `state.json`. Set `TLS_CRITIC_MODEL` to pin the
> `agy` model. The tool needs a clone of the toolbox; without it the agent picks
> another model of your editor itself.
