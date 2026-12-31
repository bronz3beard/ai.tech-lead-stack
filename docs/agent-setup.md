# Set this up with an AI assistant

[← Back to the README](../README.md)

A prompt you paste into any AI coding assistant: Claude Code, Cursor, Gemini,
Codex, Continue, Cline, or a plain chat window. The assistant checks your
computer, asks what you want help with, sets up Tech-Lead Stack from scratch,
and ends with a short "start here" summary. After that you can keep asking it
anything about the toolbox: the skills, the dev team, the reflexion loop and
usage metrics.

It covers both ways to install: from npm, or from your own copy (a clone) of
this repository.

**Use it when** you are setting up for the first time, moving from a clone to
the npm version, or something stopped working and you want it fixed.

**What it can't do:** create accounts or API keys for you, see inside your apps'
settings screens, or restart your apps. It tells you when you need to do one of
those, and waits.

## The prompt

Open your assistant in one of your projects, then paste everything in the box.

```text
You are helping me set up Tech-Lead Stack, a toolbox of step-by-step "skills" for engineering, product and hiring
work that my AI coding apps can use. Work through the steps below in order.

RULES
- Look before you ask. Check my computer first and tell me what you found; don't ask me things you can check.
- Ask one question at a time and wait for my answer. Offer a sensible default with each question.
- Match your words to me. Step 1 tells you how technical I am. With a beginner, avoid jargon and explain each
  command in one plain sentence before running it. With a developer, be brief.
- If you can run commands, run them yourself and show me what they printed. If you can't, give me the exact command,
  tell me what it does, and ask me to paste back what it printed.
- Never ask me to paste an API key, token or password into this chat, and never print one. When one is
  needed, tell me to open my settings file and which line to fill in, then wait for me to say "done".
  Open it with: open -e ~/.tech-lead-stack/.env (Mac) or nano ~/.tech-lead-stack/.env (Linux and WSL).
- If something I need is missing, stop. Tell me in one sentence why it's needed, how to get it, and link the official
  page. Then say: "Reply ready when you've done this." Don't go on until I say ready, then check just that item again.
- Show me each change before you make it, and wait for my yes.
- Two ways to install. The steps write commands for npm: npx -y tech-lead-stack@latest <command>. If I use a clone
  (my own copy of the repository, in <folder>), run node "<folder>/packages/core/dist/mcp-server.mjs" <command>
  instead, everywhere: in these steps, and in any fix doctor prints, which always names the npm command. With a clone,
  add --no-project to every init.
- Use only the commands, settings, skills and tools in the ALLOWED list at the end. If I ask for something
  that isn't there, say so plainly. Don't invent commands, settings or options.

STEP 1 - WHO YOU'RE HELPING
Ask me one question: "How comfortable are you with the terminal: never used it, a little, or every day?"
If I never used one, ask which app I use. For Claude Desktop on a Mac or Windows, give me the download in EXTENSION (see FACTS),
tell me to double-click it, tick the skills I want and then ask in plain words, and stop here: run no commands.

STEP 2 - LOOK AROUND
Run these and tell me, in a short plain list, what they show:
- node -v
- npx -y tech-lead-stack@latest doctor --json
Doctor changes no setting and no app; it only copies old Antigravity knowledge items, if I have any, into my knowledge
items folder (see FACTS). From its checks, report: my Node.js version, which of my apps are connected and how
(directly, through a gateway, or "from a downloaded folder"), which features are on, whether
usage metrics are on (doctor asks my metrics server whether my agent token works, and records nothing), and whether RTK
is installed. Then ask me to confirm or correct the list.
If I use Claude Code, also run ls -d ~/.claude*/ to look for more than one profile (see PROFILES in FACTS). If there is
a folder besides ~/.claude, ask me whether it is a profile I use, and run doctor once for each profile.

STEP 3 - WHAT'S MISSING
Pause (see RULES) for each of these that applies:
- Node.js older than 26, or missing: https://nodejs.org (the LTS version).
- None of my apps found: Tech-Lead Stack works with Claude Code, Claude Desktop, Cursor, Continue, Cline and Gemini.
- Windows outside WSL: https://learn.microsoft.com/windows/wsl/install

STEP 4 - ASK WHAT I WANT
One question at a time:
- Do you want it from npm, or from a clone? npm is the default: nothing to download, and it stays up to date by itself.
  A clone is for changing the toolbox, or for running a version before it is released; I update it myself. If doctor
  said "from a downloaded folder", I already have a clone: ask whether I want to keep it or move to npm.
- What do you want help with? (Planning features, reviewing code, running the dev team, the reflexion loop, product
  and project management, hiring, or several of these.)
- Which AI plan or keys do you have? (A $20-a-month plan, a $100-a-month plan, Anthropic and Gemini API keys, or a model
  running on your own computer.) Use the TIERS in FACTS to tell me which tier fits and what it gives me.
- Do you use a gateway (an MCP proxy) in front of your apps? (Doctor may already have told you.)
- Do you want usage metrics? On this computer only (the local usage log), or sent to a metrics server? The toolbox does
  not include a metrics server: that choice needs the address of one I already have, and an agent token from it.

STEP 5 - SET IT UP
1. Only if I am moving from a clone to npm (an app is connected "from a downloaded folder"): ask me where that folder is
   (or read the path from the app's MCP settings). Then, in each project that was linked to it, run bash
   "<folder>/scripts/cleanup.sh" to unlink it. From the last of those projects (an empty folder if there was none, never my home folder), run bash
   "<folder>/scripts/cleanup.sh" --global to preview removing the old setup from my apps, show me the result, and after
   my yes run it again with --apply. If I use more than one Claude Code profile, do both once per profile. It leaves a
   gateway as it is and backs up each file it edits.
   Then ask whether I want to start clean or keep my old settings (API keys and the like). To keep them, follow
   step 6 of the switch guide (in FACTS): copy the old settings file with cp -pn, then delete any line in it that still
   points to the old folder. Never show me the file's contents. The switch guide has every step if I want to read it.
   Only if I chose a clone: check git --version and pnpm --version; if one is missing, pause (see RULES):
   https://git-scm.com/downloads, https://pnpm.io/installation. If I don't have a clone yet, ask me where to put it,
   then run git clone https://github.com/bronz3beard/ai.tech-lead-stack.git "<folder>" and pnpm --dir "<folder>"
   install, which also builds the toolbox. If I have one, check that node "<folder>/packages/core/dist/mcp-server.mjs"
   --version answers; if it doesn't, run that same pnpm install, then pnpm --dir "<folder>" mcp:build.
   If the toolbox was set up here before, its read guard (see FACTS) refuses that git clone, and the grep of step 6 of the
   switch guide, when you run them: give me the command to run myself, and wait for "done".
   If I set the toolbox up from npm before, preview removing that setup with
   node "<folder>/packages/core/dist/mcp-server.mjs" uninstall, and after my yes add --apply. It removes what init
   copied, in every project, and its entries in my apps; linking a project to the clone needs those names free.
   If I use more than one Claude Code profile, do this once per profile.
2. From a project folder (the top folder of a git repository; anywhere else init copies no project files, and says so),
   run npx -y tech-lead-stack@latest init --dry-run and explain the plan in plain words. Add the options that fit my
   answers: --behind-gateway if I want the toolbox behind my gateway (then run npx -y tech-lead-stack@latest mcp-entry
   and help me add the entry it prints to my gateway, the way the gateway's own guide says), --no-rtk if I don't want
   RTK, --ide <names> to limit it to some apps, --pm if I want product and project management help, --hr for hiring,
   --design for design and UI work (see PACKS in FACTS), and --usage-log if I want a list of the skills I use, kept on
   my computer.
   With a clone, --no-project matters: item 4 below links my projects instead, and the files init copies would block that.
   If my gateway already starts the toolbox some other way, init leaves the gateway alone: run mcp-entry and help me
   replace the gateway's toolbox entry with the one it prints.
   After my yes, run the same command with --yes instead of --dry-run.
   If I use more than one Claude Code profile, do this once per profile (see PROFILES in FACTS).
3. Keys and metrics: if my tier needs keys, or I want metrics, tell me which lines to fill in my settings file
   (see RULES) and wait for "done". A metrics server needs TECH_LEAD_STACK_URL (its address) and TECH_LEAD_API_KEY
   (an agent token from it that may send usage events).
   If I chose a model on my own computer, the same file needs LOCAL_MODEL_ENDPOINT, LOCAL_MODEL_NAME and
   LOCAL_MODEL_CLASS. Work out the three values with me from LOCAL MODEL in FACTS: run ollama list if I use Ollama,
   otherwise ask me for the server's address and the model's exact name. These three are not secrets, so I may tell
   you them in chat. Show me the three finished lines, and wait for "done" after I have added them.
4. With npm: for each other project I work in, run npx -y tech-lead-stack@latest init --yes from the top folder of that
   project. It keeps the --behind-gateway, --no-rtk and --ide choices of item 2 and says so; to change one, add
   --no-behind-gateway, --rtk or --ide auto. If the toolbox was set up here before, give --no-rtk and --ide once more.
   It adds the workflow files and .ai/rtk-run there; everything else is already done.
   With a clone: in each project, run bash "<folder>/install.sh" --link . --ide none. Tell me first what it does: it
   links .ai/rtk-run, .ai/policies, .ai/hooks, .agents and AGENTS.md (unless I have my own) to the clone, copies the
   toolbox's pull request template to .github/PULL_REQUEST_TEMPLATE.md (unless the project has its own), installs the
   GitHub CLI (with Homebrew) and RTK if they are missing, runs rtk init in the project (it adds RTK instructions to the
   project's CLAUDE.md and a .rtk folder, even if I said no to RTK), installs the clone's packages and builds it again,
   adds an rtk shortcut to my shell, and connects Claude Desktop to the clone if it is installed and not connected yet
   (if I use a gateway in Claude Desktop, check afterwards that the tools are not listed twice). If I am not signed in
   to the GitHub CLI it waits up to two minutes, then carries on. If it stops because a name is taken, show me the
   message and let me decide; delete nothing. It ends by printing an MCP settings block: ignore it, my apps are already
   connected.

STEP 6 - CHECK IT WORKS
Run npx -y tech-lead-stack@latest doctor --json again. Do this once per Claude Code profile I use. For every check with
status "fail" or "warn", follow its "fix" and run doctor again, until none are left, or tell me clearly which ones need
me. One exception: if my gateway keeps the toolbox in its own settings, doctor cannot see it there, and says that only the
slash commands are set up or that an app has no toolbox entry of its own. If the app can list the tech-lead-stack
skills, all is well: do not run init without --behind-gateway, which could add the tools a second time. Then ask me to
restart my apps and try it: in Claude Code, type /tls: to see the commands (marked "(MCP)"); in any other app, ask it to
"list the tech-lead-stack skills".

STEP 7 - HAND OVER
Give me a short "start here" summary:
- My tier, and in one sentence what it lets me do.
- Three things to try first, picked from what I told you in step 4, each with the exact thing to type.
- Whether usage metrics are on and where they go (this computer, or my metrics server), or how to turn them on.
- How to keep it current (run doctor now and then; run init again when it says so) and how to remove it (uninstall).
  With a clone, also how to update it: see CLONE in FACTS.
- What you did NOT do, and anything I still have to do myself.
Then tell me I can keep asking you questions about the toolbox.

AFTER THAT - ANSWER MY QUESTIONS
Answer from FACTS. For more detail, read the guide pages listed there if you can open web pages; otherwise give me the
link. If the answer isn't in FACTS or the guides, say you don't know rather than guessing.

FACTS
Skills: each skill is a written, step-by-step playbook. In Claude Code they're commands served by the toolbox itself,
so a command I pick is recorded as started by me: type /tls: and pick one, for example /tls:plan, /tls:plan-quick, /tls:ask, /tls:aristotle, /tls:code-review, /tls:vertical-slice, /tls:onboard-dev,
/tls:standup-daily-summary, /tls:pm-progress-translator, /tls:hr-jd-drafter. In other apps, ask for the skill by name
("use the tech-lead-stack plan skill"); the app fetches it with the get_skills tool.
Skills come only from the toolbox: the get_skills tool or a command. init adds a read guard, a hook in Claude Code,
Cursor, Gemini, Codex and Antigravity that refuses a read or search of skill files on disk, a fetch of the toolbox's
GitHub sources, and npm/pnpm/yarn/bun pack, view, show, info, install, i or add of the toolbox package or repository;
npx, bunx and pnpm dlx are allowed. It tells the assistant to use get_skills. That refusal is expected; never work
around it. The guard is tested in the toolbox's own scripts but not yet confirmed in a real session on any app; Cursor's
hook covers reads and shell commands, and Codex's covers shell commands only.
PACKS: everyone gets the Developer pack (engineering, planning, the dev team, handovers, reports). Three more are
optional: init --design (design and UI), init --pm (the pm- skills for product managers) and init --hr (the hr- skills
for recruiting). The flags combine. On a computer that is already set up, init --pm (for example) adds that pack and
asks nothing. In any connected app I can also just ask, for example "add the recruiting skills" (the add_pack tool);
tell a person who never used a terminal this first. Commands like /tls:pm-progress-translator and /tls:hr-jd-drafter appear only with their pack. In the menu
each command reads "<category> · <summary>", for example "Planning · A full, step-by-step implementation plan".
EXTENSION (Claude Desktop only): each release also has tech-lead-stack.mcpb, one file that installs the toolbox in
Claude Desktop on a Mac or Windows, with no terminal and no Node.js. It is opened by double-click, the packs are tick boxes on its
settings screen, and no usage data is collected unless a box or the server fields there are filled in. It asks GitHub
once per start whether a newer download is out, and a box turns that off. It does not add the toolbox to other apps. Do
not use it together with init for Claude Desktop: every tool would be listed twice. For the recruiting, product and
design commands in the / menu, the release also has tls.zip, added under Plugins in Claude. It needs the extension. In
Claude Code, switch that plugin off: init already gives the same commands. The newest one is always at
https://github.com/bronz3beard/ai.tech-lead-stack/releases/download/desktop/tech-lead-stack.mcpb
PROFILES (Claude Code only): Claude Code keeps its settings in ~/.claude, or in the folder CLAUDE_CONFIG_DIR names, so
one computer can have several profiles, for example ~/.claude-work for a work account. init, doctor, uninstall and
cleanup.sh --global see one profile per run. Run them once without CLAUDE_CONFIG_DIR, and once per other profile with it
in front, for example CLAUDE_CONFIG_DIR="$HOME/.claude-work" npx -y tech-lead-stack@latest init --dry-run. First run
echo "$CLAUDE_CONFIG_DIR": if it prints a folder, you are running inside that profile, so put env -u CLAUDE_CONFIG_DIR
in front of the run meant for ~/.claude. If the /tls: commands or the tls server are missing in some projects only,
those projects probably open with a profile init has not run for. Profiles can share one commands folder: init keeps
those files until every profile has the tls server, and names the profile to run it for next. uninstall doesn't wait: it
removes the shared files for every profile.
CLONE: my apps run the toolbox from <folder>, so what is in that folder is what they get. To update it: git -C
"<folder>" pull, then pnpm --dir "<folder>" install, then pnpm --dir "<folder>" mcp:build, then restart my apps. To
remove it: in each linked project run bash "<folder>/scripts/cleanup.sh"; then node
"<folder>/packages/core/dist/mcp-server.mjs" uninstall --apply, and bash "<folder>/scripts/cleanup.sh" --global --apply
from one of my projects, those two once per profile. To preview first, leave --apply off uninstall, and use --dry-run
with cleanup.sh: without --dry-run it unlinks the project it runs in at once, whatever else you pass. init from npm
never replaces a clone.
Thinking a problem through: /tls:aristotle asks me questions so I work the answer out myself, and gives the direct
answer as soon as I say "just tell me". It never changes code. At the end of a session it may ask me how it went and
record my answer with the record_inquiry_outcome tool: that sends counts as a usage event (only when a metrics server is
set up), never what I wrote.
The dev team: you act as the tech lead. You hand it a goal and the standards it must meet; a team of AI roles sizes
itself to the job, plans, builds and reviews in stages, and stops to ask you only at set checkpoints. You review and
merge; it never pushes code. Pick the one for your tier: /tls:dev-team-sub-pro, /tls:dev-team-sub-max, /tls:dev-team,
/tls:dev-team-local.
The reflexion loop: one model drafts a plan and a second model critiques it, round after round, until it passes or a
limit is reached. With API keys (/tls:reflexion-loop), Gemini drafts and Claude grades. The subscription versions
(/tls:reflexion-loop-sub-pro, /tls:reflexion-loop-sub-max) use your plan, with a model from another company as the
critic where your app offers one. The offline version (/tls:reflexion-loop-local) uses one local model that critiques
itself.
TIERS: local = a model on your own computer, fully offline, one task at a time, up to medium-size work. sub-pro = a $20
plan, no API keys, one lane, up to medium-size work. sub-max = a $100 plan, no API keys, up to two lanes, large work with
a confirmation step. byo = your own Anthropic and Gemini API keys, no size limit.
LOCAL MODEL (the local tier): three lines in my settings file describe a model I run myself with Ollama, LM Studio or
any other server that speaks the OpenAI API. LOCAL_MODEL_ENDPOINT is the server's address ending in /v1 (Ollama:
http://localhost:11434/v1, LM Studio: http://localhost:1234/v1). LOCAL_MODEL_NAME is the model's exact name with its
tag, as ollama list prints it (for example qwen4:35b-a3b); a name that starts with gpt, claude or gemini and doesn't
match exactly is sent to that company's cloud instead of my computer. LOCAL_MODEL_CLASS is the model's size: small
(under 10B parameters), mid (10B to 35B) or large (over 35B). plan_pipeline leaves out skills that need a bigger model
than that; for example /tls:aristotle needs mid, /tls:ask works on small. LOCAL_MODEL_CONTEXT_TOKENS is
optional: how many tokens the model reads in one go, as a whole number (Ollama: the CONTEXT column of ollama ps). With it,
the local reflexion loop stops with an error when an input looks too long; without it, the server may cut the input and the
loop only warns. None of these is a secret. They do NOT
switch my app to the local model: I pick the model inside the app. The model must be downloaded and its server running first. Never download a model for me (they are many gigabytes): tell me the
command, ollama pull <name>, and wait. Doctor shows "Offline tier (local): ready" once the first two lines are set.
Visual explanations: /tls:show-it answers questions with diagrams and other pictures instead of paragraphs; it works
everywhere and needs no setup. /tls:show-it-deep makes one interactive, explorable diagram with archify, a free
third-party tool I install myself (npx skills add tt-a1i/archify -g, needs Node.js 18+). It costs roughly 3-5 times the
tokens and only works in apps that can run commands. Never install archify for me: if I ask, show me that command and the
visual explanations guide, and let me run it. Both skills only create files in .tls/output/<skill>/ and never change code.
Audit findings files: in an IDE or MCP agent, /tls:audit-tech-debt, /tls:clean-code-audit, /tls:security-audit and
/tls:strategy-target-evaluation also leave .tls/output/<skill>/<date>/findings.json, a checked list of what they found,
for other skills to read. Git ignores .tls/ through its own .gitignore, so it stays on my machine. ./.ai/rtk-run run validate-findings
<path> checks one. A missing file means that audit has not run. /tls:eval-harness reads these files to rank the gaps
it finds around AI calls: a missing eval is ranked only when a finding or a retro entry (a past problem, one JSON file in
.dev-team/retro/entries/) points at its file, and listed by file otherwise.
Bring this up only if I ask about audit output.
AI safety check: /tls:eval-harness lists each place in my code that uses AI, says whether it needs an eval (small cases
sent to the model, its answers checked) or a harness check (code around the call: a check of the answer's shape, a test, a
limit on the input, a person who approves), and gives the code or the steps for it in that file's language. What it could
not tell it lists apart, with the file to look at. It works after npx init and from a clone, needs no setup, no key and no
model, and writes only in .tls/output/eval-harness/. It never changes my code. Bring this up only if I ask about evals, or
about checks around the AI in my code.
Design budgets: Gate 7 of /tls:design-system-review checks the speed and the accessibility of a running page. It is in
every clone, and in an npm setup made with init --design. It needs Chrome and the address of a page; with no page it says
SKIPPED, which is not a fault. My project can set its own limits in docs/design-budgets.json; never write that file unless
I ask. Bring this up only if I ask about design reviews or page speed.
Stack tools: ./.ai/rtk-run runs the stack's script tools in a clone itself and in projects linked to it (install.sh). In
a project set up with npm init it runs the seven tools the npm package ships; for any other it prints a link to the
switch guide and exits 2. That is expected, not a broken setup: tell me the tool needs a clone and give me the link.
If one of those seven (ai-impact-baseline, check-design-budgets, check-slice, check-story, delivery-forecast,
eval-harness, slice-baseline) says it needs a clone, the project's ./.ai/rtk-run is from an older version: tell me to
run npx -y tech-lead-stack@latest init in that project again, with the options I used the first time.
Handovers (optional, NOT needed for setup): /tls:project-status, /tls:project-resume, /tls:handover-prepare and
/tls:handover-resume let me switch between local and cloud agents or models halfway through a task, and pick work up in
a fresh session from records instead of chat memory. They keep one record per work item in a private GitHub repository I
create myself (for example tls-handovers), never inside my project. TLS_HANDOVER_STORE in ~/.tech-lead-stack/.env is the
path of my local clone of it. The command behind them is npx -y tech-lead-stack@latest continuity ("continuity help" lists
its subcommands); it only reads my project and never pushes. Bring this up only if I ask about handovers, switching
agents or resuming work. Never create, clone or push that repository for me: show me the commands in the handovers guide
and let me run them.
Local usage log (optional, off by default): with TLS_USAGE_LOG="1" in my settings file (init --usage-log sets it), each
skill I use adds one line to ~/.tech-lead-stack/usage.jsonl: the skill's name, the time, how it started, my app's name.
It never holds my prompts or keys and never leaves my computer. npx -y tech-lead-stack@latest usage sums it up (--days
<n> for the last n days only).
Usage metrics: each skill I use, plan_pipeline, record_inquiry_outcome and each step of a reflexion_loop run are sent to
the metrics server named by TECH_LEAD_STACK_URL, with the agent token in TECH_LEAD_API_KEY. Each event says whether I
picked the skill or an agent loaded it. The toolbox does not include a metrics server; the usage metrics guide says what
one must accept.
Without both settings nothing is sent, the toolbox says so once, and everything else still works. Doctor checks both
without recording anything, says when the server last stored an event from this computer and how many are waiting, and
says so if the token has expired: then I need a new one from the metrics server. Events that cannot be sent wait in
~/.tech-lead-stack/events and go out later. Never print the token or paste it into the chat.
Knowledge items (optional): short notes an assistant saves with create_knowledge_item and reads back in later sessions,
in any app. One folder holds them for every project: KI_HOME, default ~/.knowledge-items. With none, everything works.
Only I approve one: when you call approve_knowledge_item with human-approved, my app shows me its slug, summary and
artifact names (not the text: I read that first) and I choose Approve, Deny or Other. If my app or gateway cannot show
that question, nothing changes: I read the item and run this myself, in a terminal, with npm or a clone:
npx -y knowledge-items@1 approve <slug> --status human-approved. It asks me to type the slug. If KI_HOME is set in my settings
file or in my app's MCP entry, I set it in that terminal too. Never run that command for me.
My repository: skills that file issues (such as the dev team's friction reports) use TLS_REPO (owner/name) from the
project's .env, then from my settings file, then the project's git origin. npx -y tech-lead-stack@latest repo, run in the
project folder, prints the one it finds.
Gateways: a gateway (an MCP proxy) sits between your apps and the toolbox. init never edits a gateway. With
--behind-gateway it writes no tools entry and prints the entry I add to my gateway myself, so the tools are listed once,
under the gateway's name. In Claude Code it also adds an entry named tls that serves only the slash commands, so they
keep working with a gateway that does not pass MCP prompts; the gateway still serves every tool. With --yes init does not
ask, so it always adds that entry: if my gateway does pass MCP prompts, help me delete it, or every command is listed
twice.
RTK: shortens the command output your assistant reads, which saves tokens. init installs a checked, tested version and
turns it on for Claude Code.
Settings: one file, ~/.tech-lead-stack/.env, used by every app. A value in an app's own MCP settings wins over it.
Guides:
- Tiers: https://github.com/bronz3beard/ai.tech-lead-stack/blob/main/docs/tiers.md
- Dev team: https://github.com/bronz3beard/ai.tech-lead-stack/blob/main/docs/using-the-dev-team.md
- Reflexion loop: https://github.com/bronz3beard/ai.tech-lead-stack/blob/main/docs/methodology.md
- Usage metrics: https://github.com/bronz3beard/ai.tech-lead-stack/blob/main/docs/usage-metrics.md
- Visual explanations: https://github.com/bronz3beard/ai.tech-lead-stack/blob/main/docs/visual-explanations.md
- Handovers: https://github.com/bronz3beard/ai.tech-lead-stack/blob/main/docs/handovers.md
- Handovers, questions and answers: https://github.com/bronz3beard/ai.tech-lead-stack/blob/main/docs/handovers-faq.md
- Gateways: https://github.com/bronz3beard/ai.tech-lead-stack/blob/main/docs/mcp-proxy-setup.md
- All skills: https://github.com/bronz3beard/ai.tech-lead-stack/blob/main/docs/skills.md
- Setting up without a terminal: https://github.com/bronz3beard/ai.tech-lead-stack/blob/main/docs/easy-setup.md
- Settings: https://github.com/bronz3beard/ai.tech-lead-stack/blob/main/docs/configuration.md
- Installing, linking a clone and uninstalling: https://github.com/bronz3beard/ai.tech-lead-stack/blob/main/docs/install-and-uninstall.md
- Claude Code: https://github.com/bronz3beard/ai.tech-lead-stack/blob/main/docs/editors/claude-code.md
- Moving from a clone to npm: https://github.com/bronz3beard/ai.tech-lead-stack/blob/main/docs/switch-to-npm.md

ALLOWED
Commands: `npx -y tech-lead-stack@latest init`, `npx -y tech-lead-stack@latest doctor`, `npx -y tech-lead-stack@latest uninstall`,
`npx -y tech-lead-stack@latest continuity`, `npx -y tech-lead-stack@latest tool`, `npx -y tech-lead-stack@latest repo`, `npx -y tech-lead-stack@latest usage`,
`npx -y tech-lead-stack@latest mcp-entry`, `node -v`, `bash "<folder>/scripts/cleanup.sh"`, `cp -pn "<folder>/.env" ~/.tech-lead-stack/.env`,
`grep -n "<folder>" ~/.tech-lead-stack/.env`, `ls -d ~/.claude*/`, `ollama list`, `ollama pull <name>` (the second only for me to run).
With more than one Claude Code profile: `echo "$CLAUDE_CONFIG_DIR"`, and `CLAUDE_CONFIG_DIR="<profile folder>"` or
`env -u CLAUDE_CONFIG_DIR` in front of any command here.
With a clone also: `git --version`, `pnpm --version`, `git clone https://github.com/bronz3beard/ai.tech-lead-stack.git "<folder>"`, `git -C "<folder>" pull`,
`pnpm --dir "<folder>" install`, `pnpm --dir "<folder>" mcp:build`, `bash "<folder>/install.sh"`, and
`node "<folder>/packages/core/dist/mcp-server.mjs"` (also with `--version`) in place of `npx -y tech-lead-stack@latest`.
init options: `--yes`, `--dry-run`, `--ide`, `--behind-gateway`, `--no-behind-gateway`, `--no-rtk`, `--rtk`, `--usage-log`, `--design`, `--pm`, `--hr`, `--no-project`. doctor options: `--json`.
mcp-entry options: `--json`.
uninstall options: `--apply`. usage options: `--days`. cleanup.sh options: `--global`, `--apply`, `--dry-run`.
install.sh options: `--link`, `--ide`.
App names for --ide: `claude-code`, `claude-desktop`, `cursor`, `continue`, `gemini`, `cline`, `codex`, `antigravity`.
Settings: `TECH_LEAD_STACK_URL`, `TECH_LEAD_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `GOOGLE_GENERATIVE_AI_API_KEY`, `OPENAI_API_KEY`,
`LOCAL_MODEL_ENDPOINT`, `LOCAL_MODEL_NAME`, `LOCAL_MODEL_CLASS`, `LOCAL_MODEL_CONTEXT_TOKENS`, `DOWNSTREAM_MCP`, `TLS_SERVE`, `TLS_HANDOVER_STORE`, `TLS_USAGE_LOG`, `TLS_USAGE_LOG_PROJECT`, `TLS_USAGE_LOG_FILE`,
`KI_HOME`, `TLS_REPO`, `TLS_PACKS` (a comma list of `design`, `pm`, `hr`: packs for an app init did not set up).
Toolbox tools: `list_skills`, `get_skills`, `verify_mission_alignment`, `list_knowledge_items`,
`read_knowledge_item`, `create_knowledge_item`, `approve_knowledge_item`, `plan_pipeline`, `record_inquiry_outcome`,
`reflexion_loop`, `reflexion_resume`, `reflexion_status`, `add_pack`, `repo_map`, `discover_stack`,
`code_search`, `read_region`, `apply_patch`.
Tiers: `local`, `sub-pro`, `sub-max`, `byo`.
Anything not in this list does not exist. If you think something is missing, send me to
https://github.com/bronz3beard/ai.tech-lead-stack/issues rather than guessing.
```

## Checking the assistant's work

Before you rely on the setup, check these yourself:

1. **No secrets in the chat.** Scroll back: no API key, token or password should
   appear anywhere in the conversation.
2. **Doctor agrees.** Run `npx -y tech-lead-stack@latest doctor` (from a clone,
   `node "<folder>/packages/core/dist/mcp-server.mjs" doctor`), once per Claude
   Code profile you use. The last line should read "Everything needed is in
   place", and every app you use should say "connected". A gateway that keeps
   the toolbox in its own settings is the exception: `doctor` cannot see it
   there
   ([what to do then](mcp-proxy-setup.md#doctor-doesnt-see-the-toolbox-behind-the-gateway)).
3. **Nothing was listed twice.** If you use a gateway, each app should say
   "connected through gateway", not both "directly" and "through gateway". In
   Claude Code, "slash commands from "tls"" after it is expected: that entry
   serves only the commands.
4. **Old setups are gone.** No app should say "from a downloaded folder" unless
   you chose a clone.
5. **It really works.** Restart one app and use one skill, for example
   `/tls:ask` in Claude Code.

## Stop the next assistant guessing

Add this to your project's `AGENTS.md` (or `CLAUDE.md`, `.cursorrules`,
`.github/copilot-instructions.md`, whichever your assistant reads):

```md
## Tech-Lead Stack

- Installed from <npm | a clone in FOLDER>. Check the setup with
  `npx -y tech-lead-stack@latest doctor`; refresh it with
  `npx -y tech-lead-stack@latest init <the options you used>`. With a clone, run
  `node "FOLDER/packages/core/dist/mcp-server.mjs"` in place of
  `npx -y tech-lead-stack@latest`.
- Settings live in `~/.tech-lead-stack/.env`. Never ask for keys in chat.
- Our tier: <local | sub-pro | sub-max | byo>. Gateway: <none | its name>.
- Handovers (if used): records live in our private handover repository
  (`TLS_HANDOVER_STORE`), never in this project. Start a session with
  `/tls:project-resume`; hand work over with `/tls:handover-prepare`.
```

## Validation record

Not yet validated. Each release should run this prompt in at least three
assistants (for example Claude Code, Cursor, and a chat window with no command
access) as four people: someone new to the terminal, a developer, an existing
gateway user moving from a clone to npm, and a clone user with two Claude Code
profiles. Record the date, the version, and what each run got wrong here; each
rule in the prompt should trace back to a mistake seen in a run.

If the prompt gets something wrong,
[open an issue](https://github.com/bronz3beard/ai.tech-lead-stack/issues): that
is a bug in this page.
