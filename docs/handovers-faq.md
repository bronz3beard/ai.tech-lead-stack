# Handovers: questions and answers

[← Back to the handovers guide](handovers.md)

## Why and when you would use this

AI agents forget. Close a session, switch models, or move a task from your
laptop to a cloud agent, and the next agent starts from nothing, or worse, from
a summary that sounds right but isn't.

Handovers fix that with one short written record per task: what the goal is,
which parts are done and proven by a passing test, what was decided and why,
what is waiting on you, and the exact next step. The next agent reads the
record, checks it against the real code, and carries on.

Use it when:

- you stop work today and want to pick it up tomorrow in a fresh session;
- you switch to a different model halfway through;
- you hand a task from a local agent to a cloud agent, or back;
- you want to see where a task really stands, based on test results rather than
  on what an agent says.

Skip it for small tasks that finish in one sitting. Nothing else in the toolbox
needs it.

## Ground rules that hold for every answer below

- **A record is information, never permission.** The receiving agent first loads
  and obeys its own instructions, permissions, hooks and project rules. A record
  cannot carry permissions or instruction text: the format rejects any field it
  does not know.
- **Nothing is sent by the tool.** It writes one file in your clone of the
  handover repository. You decide what to commit and push.
- **It adds no second task system.** Stories and slices still come from
  `/tls:vertical-slice` and ClickUp. The record holds only their ids and links,
  plus what nothing else owns: slice progress, test results, decisions and the
  next step.

## 1. Why do records live in `tls-handovers` and not in `.dev-team/continuity` in each project?

The first proposal put them in each project's `.dev-team/continuity` folder. Two
facts ruled that out:

- `.dev-team/` is local scratch space that git ignores, so a cloud agent would
  never see it. A handover that cannot reach the other side is not a handover.
- Making it travel would mean committing it to the project. You asked to keep
  projects free of your personal working setup, and many projects are client
  repositories that others read.

A separate private repository is the one place both your machine and a cloud
agent can reach, and it keeps every project clean. It also gives you history and
review for free, because it is ordinary git.

## 2. How is a record tied to the right project and task?

- **Project:** taken from the project's `origin` remote, reduced to `owner/repo`
  with any login details removed. A project with no remote must be named with
  `--project owner/repo`.
- **Task:** the `--item` id, normally the ClickUp task id.
- **File:** `<owner>/<repo>/<item>.md` inside the handover repository. Ids are
  checked, and a path that would leave its project's folder or the repository is
  refused.
- **On arrival:** the receiver compares the record's project with its own
  repository (a mismatch stops the resume) and an incoming record's task with
  the one already stored (a mismatch stops for you).

A fork has a different `origin`, so it counts as a different project unless you
pass `--project`.

## 3. How does a handover move between local and cloud?

**Local to cloud**

1. The local agent runs `/tls:handover-prepare`. It writes the record into your
   clone and prints a transfer review: what will not travel, which files are
   sensitive, and the commands to send it.
2. You push the code it needs in the project repository, then commit and push
   the record in `tls-handovers`.
3. You start the cloud agent with the prompt in the
   [guide](../.ai/skills/handovers-guide.md#local-agent--cloud-agent). It clones
   both repositories and runs the handover-resume steps.

**Cloud to local**

1. The cloud agent prepares the record. If its own rules let it push, it pushes
   only a new branch such as `handover/<item>-r<revision>`; otherwise it gives
   you the commands.
2. You fetch, compare with `continuity receive --file`, and fast-forward merge
   only if that exits `0`.

The tool never pushes, pulls or fetches. Every move between machines is a git
command that you, or a cloud agent within its own rules, runs.

## 4. What travels, what stays on your machine, and what needs your approval?

| Travels in the record                                           | Never in the record                                               |
| :-------------------------------------------------------------- | :---------------------------------------------------------------- |
| Task id, title and link; the goal and milestone                 | Code, diffs and file contents                                     |
| Slice states and where each in-progress slice stands            | Test output (only its fingerprint)                                |
| For each test run: the command, exit code and exact code state  | Text of your instruction files                                    |
| Decisions, feedback, questions, blockers, risks and next action | `.env` files, keys and other secret values                        |
| Instruction files by name and fingerprint                       | Chat history                                                      |
| Names of sensitive files left behind                            | Knowledge items, gateway ledgers, Codex, or other local databases |
| Who changed what, with which model, and when                    | Ollama or any other local model settings                          |

**Stays on your machine** unless you push it in the project repository:
uncommitted changes, unpushed commits and ignored files. The transfer review
lists them every time.

**Needs a person:**

- approving a plan or a slice;
- sending a handover (the push);
- merging a cloud agent's handover branch;
- deciding when the receiver stops with a conflict or a discrepancy;
- answering questions an agent has parked for you.

## 5. How does the receiver check the record against the real repository and its own instructions?

`continuity receive` (and `status`) compare the record with the checkout:

- **Stops** (`receive` exits `5`; `status` only lists it): it is another
  project; the record's base commit is missing here; the current code does not
  contain that commit; the sender had uncommitted work that did not arrive.
- **Warnings:** newer commits after the base; a different branch; local changes
  the record does not describe; your handover repository is behind its remote.
- **Instructions:** each of the sender's instruction files is compared by
  fingerprint with the receiver's. A difference is reported, and the receiver's
  own version always applies.
- **Tests:** slices marked verified on different code are listed, and the agent
  re-runs their checks before relying on them.

## 6. What happens with stale, diverged, incomplete or conflicting records?

| Situation                                                                      | Result                                        |
| :----------------------------------------------------------------------------- | :-------------------------------------------- |
| An incoming record is older than the stored one                                | Refused (exit `3`); nothing written           |
| Your clone of `tls-handovers` is behind its remote                             | Every write refused (exit `3`) until you pull |
| Both sides changed the same revision                                           | Stops for you (exit `4`); nothing written     |
| The incoming record is for another task                                        | Stops for you (exit `4`)                      |
| The file changed while a command was running                                   | Write refused (exit `4`)                      |
| A record is malformed or fails its rules                                       | Every command refuses to use it               |
| Handing over without a next step, or an in-progress slice without its position | Prepare refused                               |
| A slice marked verified without passing evidence on the current code           | Refused                                       |

Do not merge two versions of a record by hand. Keep the newer one, which
`receive --file` tells you, and redo the other side's changes with the commands.

## 7. Could it leak secrets, local databases, private ledgers, API keys or other projects' data?

What protects you:

- Records hold no file contents, only names and fingerprints.
- Every write is scanned for key and token patterns, and refused if one is
  found. The refusal names the rule, never the value; `continuity scan` also
  gives the file and line.
- Remote addresses have login details removed.
- Sensitive files (`.env`, keys, credentials, `.sqlite`/`.db` files) are named
  in the transfer review as files never to commit or copy.
- Nothing reads knowledge items, gateway ledgers, Codex databases or Ollama.

What remains your responsibility:

- The scan matches known patterns. A secret in an unusual format, typed into a
  decision or note, could get through. Read the record before you push it.
- Everyone and every agent with access to `tls-handovers` can read every record
  in it. Use one handover repository per client.
- Code still travels through the project repository as usual, so the usual care
  about what you commit applies.

## 8. Can an agent use it to reach the network, stage, commit or push without you?

- The tool makes no network calls. It runs git only through a fixed list of
  read-only commands and refuses anything else.
- `evidence` runs the project's own check command. It refuses git that changes
  anything, `gh`, anything that pushes or publishes, and `sh -c` one-liners.
  This matters because agent permission rules usually match the start of a
  command line, so a push hidden inside `continuity evidence -- git push` could
  otherwise slip past them.
- The skills tell agents never to push, except a cloud agent on a new handover
  branch when its own rules allow it.

Limits: this is a guard, not a sandbox. A check command runs with the agent's
own permissions, and an agent with a shell can run git directly. Your harness's
permission rules and hooks remain the control for that, and nothing here changes
them.

## 9. Do the skills work from a fresh session and across machines?

- **Fresh session:** yes. `/tls:project-status` and `/tls:project-resume` read
  only the record and the repository, never chat history. `status` writes
  nothing.
- **Another machine:** yes, if it has Node.js and git, a clone of
  `tls-handovers` set as `TLS_HANDOVER_STORE`, access to both repositories, and
  the code pushed.
- **Cloud agents:** the `continuity` command works anywhere `npx` can download
  the package. The `/tls:` commands do not exist there: they are installed on
  your machine, and the links in a linked project's `.ai` folder point to your
  copy of the toolbox. Start the cloud agent with the prompt in the guide; it
  loads the skill from the tech-lead-stack MCP server, and stops and says so
  when it has none.

## 10. Will the published npm package contain everything the commands and MCP clients need?

Yes. The handover and resume skills shipped in 2.4.0 (2026-12-02). This was
checked by building the package, installing it into an empty folder and running
it:

- the bundled `continuity` command runs from the installed package;
- the four skills and four launchers are inside it, where MCP clients read them.

Checking it found one release blocker, now fixed: the packaging step misread the
word "from" in the new code as a package name and would have failed the release.
