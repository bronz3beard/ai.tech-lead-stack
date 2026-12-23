# Knowledge items

A knowledge item is one short note on one topic, saved so that a later session
can read it: a decision and its reason, a finding, a hand-off. An agent writes
it, or you do. The next session, in any editor and with any model, can list the
summaries and read the items that matter to its task.

## You do not need any

Knowledge items are optional. With no store folder and no items, every tool and
skill works: a list is empty, and nothing is made until the first item is saved.
Nothing is saved on its own: only `create_knowledge_item` adds an item.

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
project folder (its `package.json` name, else the folder name) when the agent
gives none, and left off for the home folder itself. What holds for one project
only belongs in that project's `AGENTS.md`. Never put a secret in an item: items
are plain files that every connected agent can read.

## Adding, reading and approving

| Tool                     | What it does                                             |
| ------------------------ | -------------------------------------------------------- |
| `list_knowledge_items`   | Slugs and summaries; filter by `projectName`.            |
| `read_knowledge_item`    | One item's metadata and artifacts.                       |
| `create_knowledge_item`  | Adds an item, or updates one with the same slug.         |
| `approve_knowledge_item` | Sets the label: `draft`, `human-approved` or `rejected`. |

Add or change items only with `create_knowledge_item`; never write the files by
hand. An update keeps every field it is not asked to change (so a field another
tool added, such as `decision`, stays). Read an item before you approve it:
approval is a label, not a lock, and an update keeps it. Some hook rules in
`.ai/hooks` ask for an approved item before a skill runs. To delete an item,
delete its folder.

## Format, version 1

`metadata.json` is one JSON object. Fields not listed are allowed and kept.

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "Knowledge item metadata, format v1",
  "type": "object",
  "required": ["summary", "createdAt", "updatedAt"],
  "additionalProperties": true,
  "properties": {
    "summary": { "type": "string" },
    "createdAt": { "type": "string", "pattern": "^\\d{4}-\\d{2}-\\d{2}T" },
    "updatedAt": { "type": "string", "pattern": "^\\d{4}-\\d{2}-\\d{2}T" },
    "projectName": { "type": "string" },
    "references": { "type": "array", "items": { "type": "string" } },
    "tags": { "type": "array", "items": { "type": "string" } },
    "decision": {},
    "approval": {
      "type": "object",
      "required": ["status"],
      "properties": {
        "status": { "enum": ["draft", "human-approved", "rejected"] },
        "by": { "type": "string", "minLength": 1 },
        "timestamp": { "type": "string" }
      }
    }
  }
}
```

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
  file, so the store holds plain files only (tls refuses to read or write an
  artifact that is a link);
- an item that cannot be read is named in one line and skipped; the others are
  still copied, and the next start tries it again;
- an item with missing fields is copied as it is and counted;
- an item already in the store is never overwritten. When Antigravity's copy is
  newer and different, `doctor` names its slug: compare the two and keep the one
  you want in the store.

## Editors without tls

The same four tools come from the standalone `knowledge-items` MCP server, for a
client that does not run tls. It reads and writes the same folder. Register it
as a stdio server: command `node`, argument
`/path/to/knowledge-items/dist/mcp-server.js`, and optionally the environment
`KI_HOME=/path/to/your/store`. Its own README gives the command for each editor.

`tech-lead-stack doctor` names Codex, Gemini CLI and Antigravity (the app, the
IDE and `agy`) when they are on your computer with neither entry, with the
command that adds one. An agent with no such tool can still write the files by
hand; the tools' text and the `knowledge-manager` skill tell it not to.
