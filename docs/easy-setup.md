# Easy setup, no terminal

For people who do not write code. With the Claude Desktop app on a Mac or
Windows computer, it is one file. [Cursor, VS Code](#cursor-or-vs-code),
[ChatGPT](#chatgpt-desktop-app) and [Antigravity](#antigravity) take a few more
steps.

## Claude Desktop

1. **[Download Tech-Lead Stack](https://github.com/bronz3beard/ai.tech-lead-stack/releases/download/desktop/tech-lead-stack.mcpb)**
2. Double-click the file. Claude Desktop opens and asks to install it. If
   nothing happens, open Claude Desktop's Settings, then Extensions, Advanced
   settings, Install Extension, and pick the file.
3. Tick the skills you want: recruiting, product, design.
4. Ask in plain words, for example "write a job description for a site manager".

```mermaid
flowchart LR
  person(("You"))
  file["One downloaded file"]
  app["Claude Desktop<br/>with the toolbox"]
  person -->|"double-click"| file
  file -->|"tick your skills"| app
  person -->|"ask in plain words"| app
  classDef actor fill:#e0e7ff,stroke:#4f46e5,stroke-width:1.5px,color:#312e81
  classDef coreNode fill:#dcfce7,stroke:#16a34a,stroke-width:1.5px,color:#14532d
  classDef extNode fill:#ffe4e6,stroke:#e11d48,stroke-width:1.5px,color:#881337
  class person actor
  class app coreNode
  class file extNode
```

To add more later, just ask: "add the product management skills". Ask "what
skills do you have?" to see the list.

To remove it, open Claude Desktop's settings, then Extensions.

### Optional: commands in the `/` menu

If you would rather pick from a list than ask:

1. Do the four steps above first.
2. **[Download the command menu](https://github.com/bronz3beard/ai.tech-lead-stack/releases/download/desktop/tls.zip)**
3. In Claude, open Plugins, choose Add, then Upload plugin, and pick the file.
4. Type `/` and then `hr`, `pm` or `design`.

The plugin also reaches Claude Code if you use it with the same account. Switch
it off there.

## Cursor or VS Code

These two need one thing installed first: [Node.js](https://nodejs.org), Node.js
26 or newer. Then click the button for what you want and confirm in the app.

| Skills                         | Cursor                                                                                                                                                                              | VS Code                                                                                                                                                                                                                                                                                                                          |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Recruiting, product and design | [Add to Cursor](https://cursor.com/en/install-mcp?name=tls&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsInRlY2gtbGVhZC1zdGFjayJdLCJlbnYiOnsiVExTX1BBQ0tTIjoiaHIscG0sZGVzaWduIn19) | [Add to VS Code](https://vscode.dev/redirect?url=vscode%3Amcp%2Finstall%3F%257B%2522name%2522%253A%2522tls%2522%252C%2522command%2522%253A%2522npx%2522%252C%2522args%2522%253A%255B%2522-y%2522%252C%2522tech-lead-stack%2522%255D%252C%2522env%2522%253A%257B%2522TLS_PACKS%2522%253A%2522hr%252Cpm%252Cdesign%2522%257D%257D) |
| Recruiting only                | [Add to Cursor](https://cursor.com/en/install-mcp?name=tls&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsInRlY2gtbGVhZC1zdGFjayJdLCJlbnYiOnsiVExTX1BBQ0tTIjoiaHIifX0%3D)           | [Add to VS Code](https://vscode.dev/redirect?url=vscode%3Amcp%2Finstall%3F%257B%2522name%2522%253A%2522tls%2522%252C%2522command%2522%253A%2522npx%2522%252C%2522args%2522%253A%255B%2522-y%2522%252C%2522tech-lead-stack%2522%255D%252C%2522env%2522%253A%257B%2522TLS_PACKS%2522%253A%2522hr%2522%257D%257D)                   |
| Product only                   | [Add to Cursor](https://cursor.com/en/install-mcp?name=tls&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsInRlY2gtbGVhZC1zdGFjayJdLCJlbnYiOnsiVExTX1BBQ0tTIjoicG0ifX0%3D)           | [Add to VS Code](https://vscode.dev/redirect?url=vscode%3Amcp%2Finstall%3F%257B%2522name%2522%253A%2522tls%2522%252C%2522command%2522%253A%2522npx%2522%252C%2522args%2522%253A%255B%2522-y%2522%252C%2522tech-lead-stack%2522%255D%252C%2522env%2522%253A%257B%2522TLS_PACKS%2522%253A%2522pm%2522%257D%257D)                   |
| Design only                    | [Add to Cursor](https://cursor.com/en/install-mcp?name=tls&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsInRlY2gtbGVhZC1zdGFjayJdLCJlbnYiOnsiVExTX1BBQ0tTIjoiZGVzaWduIn19)         | [Add to VS Code](https://vscode.dev/redirect?url=vscode%3Amcp%2Finstall%3F%257B%2522name%2522%253A%2522tls%2522%252C%2522command%2522%253A%2522npx%2522%252C%2522args%2522%253A%255B%2522-y%2522%252C%2522tech-lead-stack%2522%255D%252C%2522env%2522%253A%257B%2522TLS_PACKS%2522%253A%2522design%2522%257D%257D)               |

## ChatGPT desktop app

Install [Node.js](https://nodejs.org) 26 or newer first. Then:

1. Open Settings, then MCP servers, and select Add server.
2. Name it `tls`, choose STDIO, and give the command `npx -y tech-lead-stack`.
   If there is a separate box for arguments, put `npx` as the command and `-y`
   and `tech-lead-stack` as the arguments.
3. Save it, then select Restart.
4. Ask: "add the recruiting skills" (or product, or design).

On Windows, if it does not start, use `cmd` as the command and `/c`, `npx`, `-y`
and `tech-lead-stack` as the arguments.

## Antigravity

Install [Node.js](https://nodejs.org) 26 or newer first. Then open the settings
file:

- **Antigravity app:** Plugins, Installed, scroll to MCP Servers, choose Copy
  Config File Path, and open that file.
- **Antigravity IDE:** the `…` at the top of the agent panel, MCP Servers,
  Manage MCP Servers, then View raw config.

Put this in the file and save it. If it already lists other servers, add only
the `tls` entry inside `mcpServers`.

```json
{
  "mcpServers": {
    "tls": { "command": "npx", "args": ["-y", "tech-lead-stack"] }
  }
}
```

Then ask: "add the recruiting skills" (or product, or design).

On Windows, if it does not start, use `"command": "cmd"` and
`"args": ["/c", "npx", "-y", "tech-lead-stack"]`.

## What is collected

Nothing, unless you say so. In Cursor, VS Code, ChatGPT and Antigravity, the
steps above send and keep no usage. In Claude Desktop, the extension's settings
screen has these:

- **Keep a list of the skills I use** saves the list on your computer only.
- **Usage server address** and **token** send usage to your team's server. Your
  team gives you both. Leave them empty and nothing is sent.
- **Tell me about new versions** asks GitHub once per start whether a newer
  download is out. Nothing about you is sent. Untick it to stop.

[Usage metrics](usage-metrics.md) says what each list holds.

## New versions

The file does not update itself. When a newer one is out, the list of skills
says so. Download it and double-click it again.

## What does not work

- Claude, ChatGPT or Gemini in a web browser or on a phone. The toolbox runs on
  your computer, and those cannot reach it.
- The Gemini app. Google's help only describes adding servers that have a web
  address.
- Claude Code, Gemini CLI, Continue, Cline and the Codex command line are
  developer tools: use the [developer setup](agent-setup.md).
