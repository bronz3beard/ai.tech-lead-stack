# Usage metrics

[← Back to the README](../README.md)

The toolbox can count which skills you use, at three levels. Each level is off
until you turn it on, and each is its own choice: turning one on never turns on
another.

A skill's use is counted only when it loads through the toolbox's MCP server:
when you pick a command (the editor asks the server for that prompt) or when an
agent calls the `get_skills` tool.

## Level 1: the local usage log

One line per skill use, kept in a file on your computer. Nothing is sent
anywhere, and no account, address or token is needed.

Turn it on with `tech-lead-stack init --usage-log`, by answering `1` when init
asks, or by putting `TLS_USAGE_LOG="1"` in `~/.tech-lead-stack/.env`.

Each line holds the skill's name, the time, how it was started (`prompts/get`
for a command you picked, `tools/call` for an agent's `get_skills` call),
whether it loaded, how long that took, and your editor's name. With
`TLS_USAGE_LOG_PROJECT="1"` it also holds the project's name.

The log is `~/.tech-lead-stack/usage.jsonl`, or the file `TLS_USAGE_LOG_FILE`
names. Over 5 MB it moves to `usage.1.jsonl` (replacing an older one) and a new
log starts. Two MCP servers moving it at the same moment can drop the older
history.

See what it holds with:

```bash
tech-lead-stack usage            # all time
tech-lead-stack usage --days 30  # the last 30 days
```

It prints the number of skill uses (loaded, and asked for but not found), the
most-used skills, and the skills you have never used. It reads both log files.

To turn it off, remove the `TLS_USAGE_LOG` line or set it to anything but `1`.
Delete the log files whenever you like. Settings:
[Local usage log](configuration.md#local-usage-log).

## Level 2: your own metrics site

The MCP server sends each skill and tool call to a web app you run yourself, the
toolbox's dashboard. It does this only when both `TECH_LEAD_STACK_URL` (your
dashboard's address, `https://`, or `http://` for localhost only) and
`TECH_LEAD_API_KEY` (an agent token with "Send usage events") are set. Without
both it sends nothing. The toolbox has no built-in address. Each event names the
skill, the project and its git branch, the model and agent, how long it took,
and who sent it. Setup: [Agent tokens](web-app.md#agent-tokens).

## Level 3: sharing counts with the maintainer

Coming with the web-app split. It will be off by default, and when you turn it
on it will send weekly counts only, taken from your local log (level 1). Until
then nothing is shared with the maintainer.

## What the local log never holds

The skill's text, your prompts, tool arguments, file contents, API keys and
tokens. The toolbox writes the log and reads it for `tech-lead-stack usage`;
nothing else is done with it.
