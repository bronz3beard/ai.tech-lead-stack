# Knowledge items

A knowledge item is one short note on one topic, saved so that a later session
can read it: a decision and its reason, a finding, a hand-off. An agent writes
it, or you do. The next session, in any editor and with any model, can list the
summaries and read the items that matter to its task.

tls keeps no store code of its own: it uses the `knowledge-items` package,
version 1.3.1 or a newer 1.x, from npm
([npmjs.com/package/knowledge-items](https://www.npmjs.com/package/knowledge-items);
source at
[github.com/bronz3beard/knowledge-items](https://github.com/bronz3beard/knowledge-items)).
It also has a command line and its own MCP server. Its README is the full guide;
this page is what tls adds.

## You do not need any

Knowledge items are optional. With no store folder and no items, every tool and
skill works: a list is empty, and nothing is made until the first item is saved.
An item is added by `create_knowledge_item`, by `get_skills` when the agent
passes it a `story` or a `slice` (saved as the items `feature-spec` and
`atomic-batches`), and by the copy from
[Antigravity's folders](#items-from-antigravitys-folders).

## Where they live

One folder on your computer holds every item, for every project: `KI_HOME` (an
absolute path, set like any other setting: see
[configuration](configuration.md)), else `~/.knowledge-items`. A relative
`KI_HOME` is refused with a plain message.

```text
~/.knowledge-items/
  database-choice/        the slug: the item's name
    metadata.json         summary, dates, optional project tag, tags, approval
    artifacts/
      decision.md         the detail, as Markdown
```

A slug holds only lowercase letters, digits and hyphens, starts with a letter or
digit, and is at most 100 characters (`^[a-z0-9][a-z0-9-]{0,99}$`). Any other
slug is refused.

Items are global. The project is an optional tag, filled from your editor's
project folder (the nearest `package.json` name, else the folder name) when the
agent gives none, and left off for the home folder itself. What holds for one
project only belongs in that project's `AGENTS.md`. Never put a secret in an
item: items are plain files that every connected agent can read.

## Adding, reading and approving

| Tool                     | What it does                                                      |
| ------------------------ | ----------------------------------------------------------------- |
| `list_knowledge_items`   | Slugs and summaries, 50 a page; `limit`, `offset`, `projectName`. |
| `read_knowledge_item`    | One item's metadata and artifacts.                                |
| `create_knowledge_item`  | Adds an item, or updates one with the same slug.                  |
| `approve_knowledge_item` | Sets the label. For `human-approved` it asks you first.           |

Add or change items only with `create_knowledge_item`; never write the files by
hand. An update keeps every field it is not asked to change (so a field another
tool added, such as `decision`, stays). Read an item before you approve it: an
approval is for the text that was approved. An update that changes the summary
or an artifact makes the item a draft again. An item whose files were changed by
hand reads with a warning, counts as not approved, and cannot be approved until
it is saved again with `create_knowledge_item`. One hook rule in `.ai/hooks`,
`build-requires-approved-spec`, stops a build skill while an item named `plan`
exists and is not approved; with no such item the skill runs. To delete an item,
delete its folder.

A `story` or `slice` passed to `get_skills` is saved as the item `feature-spec`
or `atomic-batches`, by the same rules: not approved until a person approves it.
Versions before this one saved both as `human-approved`, also when an agent
wrote the text, and that label stays until the text changes. If you have these
two items, read them, and set the label back to `draft` with
`approve_knowledge_item` when you did not approve them.

### Only you approve

The label is `draft`, `human-approved` or `rejected`. An agent can set `draft`
and `rejected`. For `human-approved` the server asks you in your editor: it
shows the slug, the summary and the artifact names, and you pick **Approve**,
**Deny** or **Other** with a note for the agent. Only Approve changes the item.
Nothing changes when you close the question, when the agent's call is cancelled,
or when the item changed while you were deciding.

An editor without MCP elicitation, or a gateway that does not pass it on, cannot
show the question. Nothing changes then either, and the agent tells you to
approve the item yourself. Read it, then run this in a terminal, whether you use
tls from npm or from a clone:

```bash
npx -y knowledge-items@1 approve <slug> --status human-approved
```

It asks you to type the slug. It does not read the toolbox's settings: if
`KI_HOME` is set in a settings file or in your editor's MCP entry for tls, set
it in that terminal too, or the item is not found.

An item with no `contentHash` (written before content hashes, such as one copied
from Antigravity) has to be saved again with `create_knowledge_item` before the
server can ask about it. The terminal command approves it as it is.

The label is not a lock: a program that can write the store folder can write the
label too.

## Format, version 1

`metadata.json` is one JSON object: `summary`, `createdAt` and `updatedAt` are
required; `projectName`, `references`, `tags`, `approval`, `contentHash` and
`supersedes` are optional; any other field is allowed and kept. The package's
[`spec/format-v1.md`](https://github.com/bronz3beard/knowledge-items/blob/v1.3.1/spec/format-v1.md)
and
[`spec/metadata.schema.json`](https://github.com/bronz3beard/knowledge-items/blob/v1.3.1/spec/metadata.schema.json)
are the format's one source.

Artifacts are the files in `artifacts/`. A reader that is strict (a local-model
orchestrator, say) may pass over an item without `projectName` or `updatedAt`,
and may trust only `human-approved` items.

## Items from Antigravity's folders

Before this store, items lived in Antigravity's own folders under `~/.gemini/`
(`antigravity`, `antigravity-ide` and `antigravity-cli`, each with a `knowledge`
folder). At every server start and every `tech-lead-stack doctor` run, tls
copies each item folder from them that the store does not have yet:

- the old folders are only read, never changed; plain files such as
  `knowledge.lock` stay behind;
- links inside an item stay behind and are counted: a link could point at any
  file, so the store holds plain files only (a read leaves out an artifact that
  is a link, and a write to one is refused);
- an item that cannot be read is counted as skipped; the others are still
  copied, and the next start tries it again;
- an item with missing fields is copied as it is and counted;
- an item already in the store is never overwritten. When Antigravity's copy is
  newer than the store's, or as old, and different, `doctor` names its slug:
  compare the two and keep the one you want in the store. An item you changed in
  the store after it was copied is not named.

The copy itself is the package's; tls passes it these three folders and prints
one `[tls] knowledge-items: ...` line on stderr when it copied an item or found
one that differs.

## Editors without tls

The same tools come from the package's own MCP server, for a client that does
not run tls. It reads and writes the same folder. Register it as a stdio server:
command `node`, argument `/path/to/knowledge-items/dist/mcp-server.js`, and
optionally the environment `KI_HOME=/path/to/your/store`. It offers
`approve_knowledge_item` only when started with `--allow-approve`; tls's own
approve tool has no such switch, because it asks you. Its README gives the
command for each editor.

`tech-lead-stack doctor` names Codex, Gemini CLI and Antigravity (the app, the
IDE and `agy`) when they are on your computer with neither entry, with the
command that adds one. An agent with no such tool can still write the files by
hand; the tools' text and the `knowledge-manager` skill tell it not to.
