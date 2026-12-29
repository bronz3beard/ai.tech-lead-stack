# Reflexion Issue Runner

The Reflexion Issue Runner enables cloud-based scheduling of the AI engineering
loop. It allows engineers to kick off and guide the iterative process of
planning, critiquing, and refining purely through GitHub Issues—even from a
mobile device.

## The Workflow ("Label at Night, Answer Over Coffee")

1. **Start the Loop:** Create an issue describing your goal. Apply the
   `reflexion:run` label.
2. **Review Feedback:** The automated loop runs (generator & critic) and leaves
   a comment on the issue, then uploads an artifact with its findings. The
   comment includes the adjudicator verdict and interview questions, or says
   that the plan did not pass before the revisions ran out.
3. **Resume the Loop:** Over coffee, reply to the issue starting with
   `/reflexion answers`, and include your filled-in YAML block based on the
   provided answers template.
4. **Final Approval:** Repeat until satisfied, then approve it to generate a
   final `ide-prompt.md`: put `directive: "approve"` in the YAML block of your
   reply. The runner then adds the `reflexion:approved` label to the issue.

You can also start a run by hand from the Actions tab (`workflow_dispatch`, with
the issue number as input).

## Setup & Configuration

### Required Secrets

Ensure the repository has the following Action secrets configured:

- `GEMINI_API_KEY`: Used for generation (Google AI SDK).
- `ANTHROPIC_API_KEY`: Used for the Critic & Adjudicator (Anthropic AI SDK).

### Environment Variables

Configure these repository variables (defaults are applied securely if unset):

- `REFLEXION_MAX_COST_USD` (Default: `3`): the cost limit, in USD, of each run.
  The runner passes it to the reflexion command, which stops the run when the
  recorded cost has reached it. A value that is not a number above 0 stops the
  command with an error. The runner always sets a limit (`3` when the variable
  is unset) and passes no token limit. It passes the limit again on every
  `/reflexion` reply, so the variable's value at that time applies: raise the
  variable to raise the limit of a run that is waiting for answers. An answer to
  a limit question can lower the cost limit for the session it is given in. It
  cannot go above the runner's limit, and on the next reply the runner's limit
  applies again. The limit cannot be removed here. So a run whose planner,
  critic, adjudicator or spare model has no listed or estimated price is refused
  at the start, before any model is called. The reason and the model to change
  are posted as a comment on the issue, and are in the Actions log. The workflow
  passes no model setting, so this only happens after you add one (for example
  `MODEL_PLANNER`) to the workflow's `env` block. The only way out is a model
  with a price: set that setting to one of the models the log lists, or remove
  it. See [Its cost](tiers.md) for which models have a price.
- `REFLEXION_MAX_REVISIONS` (Default: `3`): a whole number from 0 to 10. Any
  other value stops the command with an error.
- `REFLEXION_AUTHORIZED_ACTORS` (comma-separated GitHub logins that may start
  the runner besides owners, members and collaborators; default: the
  repository's owner)

## Security Model

- **Authorized triggers only:** the run continues only if the actor is listed in
  `REFLEXION_AUTHORIZED_ACTORS`, or the commenter (for `/reflexion` comments) or
  the issue's author (for the label) is an owner, member or collaborator. Any
  other attempt gets a rejection comment and the run fails.
- **No Push:** The runner is structurally prohibited from pushing code. The
  pipeline communicates via read-only state files and outputs solely as
  artifacts/comments.
- **Isolated Artifacts:** Loop state and execution outputs are safely zipped
  into a workflow artifact named `reflexion-state-<issue#>`, kept for 14 days
  (`retention-days: 14`). After that, a `/reflexion` reply cannot find the
  earlier state.
- **Controlled I/O Boundaries:** LLMs only receive the parsed issue brief, the
  YAML answers block, and what the repository is built with: a one-line summary
  and the start of up to 8 manifest files in its root folder, such as
  `package.json`.
- **Untrusted Input Processing:** Comments are defensive-parsed using
  deterministic regex boundary extraction avoiding direct LLM routing.

## Troubleshooting

- **Missing Keys:** If a run immediately fails with a diagnostic comment stating
  missing API keys, check GitHub Secrets.
- **A run is refused or stops:** the runner posts a comment on the issue that
  says why, in the reflexion command's own words, and what to do. This covers a
  cost limit that cannot be kept (a model with no price), a
  `REFLEXION_MAX_COST_USD` that is not a number above 0, a limit that was
  reached, and any other error of the command. The runner tells the command that
  the limit is its own (it sets `REFLEXION_COST_LIMIT_FROM=runner` for the
  command; this setting is internal to the runner, so do not set it yourself:
  the command then reads no settings file), so the reason never says to remove
  the limit: it says that the limit cannot be removed here, where to raise it,
  and that every model of the run must have a price. The comment also says where
  the setting lives in this runner and links the Actions log. Before the reason
  is posted, the runner cuts out of it each value of 6 characters or more of an
  environment variable whose name ends in `_KEY`, `_TOKEN`, `_SECRET` or
  `_PASSWORD`, in any letter case. A secret under another name, or a shorter
  one, is not cut out. A reason longer than 6000 characters is cut there, and
  the comment says so. If the comment cannot be posted, the run still fails and
  the reason is in the Actions log.
- **You stop a run:** an answer with `directive: stop` ends the run. The runner
  posts a status comment that says so; the job does not fail.
- **Cap Reached:** a run stops with a comment when its cost limit is reached,
  and a new run is refused after `10` loop turns on one issue.
- **Stuck State:** Due to concurrency boundaries per issue, parallel comments on
  the same issue will wait.
