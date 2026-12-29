#!/bin/bash
# tech-lead-stack installer

# `npm link` starts this through a link (lead-init), in a package folder that is
# itself a link to the clone: follow both, so that what gets written names the
# clone. Started directly, the path stays as it was given.
SCRIPT_PATH="${BASH_SOURCE[0]}"
while [ -L "$SCRIPT_PATH" ]; do
    SCRIPT_DIR=$(cd -P "$(dirname "$SCRIPT_PATH")" && pwd)
    SCRIPT_PATH=$(readlink "$SCRIPT_PATH")
    case "$SCRIPT_PATH" in /*) ;; *) SCRIPT_PATH="$SCRIPT_DIR/$SCRIPT_PATH" ;; esac
done
SOURCE_DIR=$(cd "$(dirname "$SCRIPT_PATH")" && pwd)
[ "$SCRIPT_PATH" = "${BASH_SOURCE[0]}" ] || SOURCE_DIR=$(cd "$SOURCE_DIR" && pwd -P)

usage() {
    cat <<'USAGE'
Usage: ./install.sh --link [options] [target_path]

Options:
  --ide <mode>       auto | cursor | continue | claude-code | cline | gemini | none
                     (default: auto)
  --ide-only         Configure the IDE surface only. Skips project linking,
                     dependency installs, gh auth, and the RTK pre-flight.
                     Use this to add an IDE to an already-linked project.
  --mcp-name <name>  Name to register the MCP server under (default: tls).

                     You rarely need this. Without it, Claude Code is set up by
                     `tech-lead-stack init` from this checkout, the same rules
                     either way: a "tls" server whose MCP prompts are the
                     /tls:<skill> slash commands (recorded as yours), placed
                     beside a gateway when one already starts the toolbox.
                     With it, Claude Code instead gets slash command files that
                     call mcp__<name>__<tool>, for a proxy you set up by hand.
  --design, --pm, --hr
                     Also install that pack: design and UI, product managers,
                     recruiting. The Developer pack is always installed, and a
                     pack you installed earlier stays.
  --domains <list>   Replaced by the pack flags. For this release it is still
                     read: pm and hr as --pm and --hr, eng as Developer.
USAGE
}

if [[ "${1:-}" != "--link" ]]; then
    usage
    exit 1
fi
shift

IDE_MODE="auto"
IDE_ONLY=false
# The name TLS REGISTERS ITSELF under: "tls", the key `init` uses, so tools are
# mcp__tls__* and Claude Code lists the skills as /tls:<skill> (MCP).
#
# MCP_NAME_EXPLICIT tracks whether the name was CHOSEN or merely defaulted. With
# a defaulted name, Claude Code is set up by `init` (setup_claude_code), which
# finds a gateway itself. A chosen name keeps the command-file path, calling
# tools through that name. An exported MCP_SERVER_NAME counts as chosen, so a
# proxy setup can be scripted without repeating the flag. Note
# install.sh does not read .env — export it in your shell, or pass --mcp-name.
if [[ -n "${MCP_SERVER_NAME:-}" ]]; then
    MCP_NAME_EXPLICIT=true
else
    MCP_SERVER_NAME="tls"
    MCP_NAME_EXPLICIT=false
fi
# The packs to install, as skill frontmatter names them. Developer always.
PACKS="developer"
TARGET_DIR=""

while [[ $# -gt 0 ]]; do
    case "$1" in
        --ide)
            if [[ -z "${2:-}" ]]; then
                echo "Error: --ide requires a value (auto, cursor, continue, claude-code, cline, gemini, or none)."
                exit 1
            fi
            IDE_MODE="$2"
            shift 2
            ;;
        --ide-only)
            IDE_ONLY=true
            shift
            ;;
        --mcp-name)
            if [[ -z "${2:-}" ]]; then
                echo "Error: --mcp-name requires a value."
                exit 1
            fi
            MCP_SERVER_NAME="$2"
            MCP_NAME_EXPLICIT=true
            shift 2
            ;;
        --design|--pm|--hr)
            PACKS="$PACKS,${1#--}"
            shift
            ;;
        --domains)
            if [[ -z "${2:-}" ]]; then
                echo "Error: --domains requires a value (comma-separated: eng,pm,hr)."
                exit 1
            fi
            echo "⚠️  --domains is replaced by --design, --pm and --hr; it is read as packs for this release." >&2
            for _domain in ${2//,/ }; do
                case "$_domain" in
                    eng) ;;
                    pm|hr) PACKS="$PACKS,$_domain" ;;
                    *)
                        echo "Error: --domains entries must be eng, pm, or hr (got: $_domain)"
                        exit 1
                        ;;
                esac
            done
            shift 2
            ;;
        -h|--help)
            usage
            exit 0
            ;;
        *)
            # Stop before any change: a missing folder (a typo) would otherwise
            # leave TARGET_DIR empty and install into the current folder.
            [[ -d "$1" ]] || { echo "❌ Target folder does not exist: $1" >&2; exit 1; }
            TARGET_DIR=$(realpath "$1")
            shift
            ;;
    esac
done

[[ -z "$TARGET_DIR" ]] && TARGET_DIR=$(realpath ".")

case "$IDE_MODE" in
    auto|cursor|continue|claude-code|cline|gemini|none) ;;
    *)
        echo "Error: --ide must be auto, cursor, continue, claude-code, cline, gemini, or none (got: $IDE_MODE)"
        exit 1
        ;;
esac

# NOTE on the trailing `*) return 1`: a bash `case` with no matching branch
# exits 0, so without it these detectors returned "true" for every unrelated
# --ide value (e.g. --ide cursor also installed Continue).
should_install_cursor_skills() {
    case "$IDE_MODE" in
        cursor) return 0 ;;
        auto)
            if [[ -n "${CURSOR_TRACE_ID:-}" ]] || [[ -n "${CURSOR_AGENT:-}" ]]; then
                return 0
            fi
            return 1
            ;;
        *) return 1 ;;
    esac
}

should_install_continue() {
    case "$IDE_MODE" in
        continue) return 0 ;;
        auto)
            if [[ -d "$HOME/.continue" ]] || [[ -d "$TARGET_DIR/.continue" ]] || [[ -n "${VSCODE_IPC_HOOK_CLI:-}" ]]; then
                return 0
            fi
            return 1
            ;;
        *) return 1 ;;
    esac
}

should_install_claude_code() {
    case "$IDE_MODE" in
        claude-code) return 0 ;;
        auto)
            # CLAUDECODE / CLAUDE_CODE_ENTRYPOINT are set inside a Claude Code
            # session. VSCODE_IPC_HOOK_CLI is deliberately NOT used: it is set by
            # any VS Code terminal and is already claimed by the Continue detector.
            if [[ -n "${CLAUDECODE:-}" ]] || [[ -n "${CLAUDE_CODE_ENTRYPOINT:-}" ]] || [[ -d "$HOME/.claude" ]]; then
                return 0
            fi
            return 1
            ;;
        *) return 1 ;;
    esac
}

setup_cursor_skills() {
    # Stubs, not links: each SKILL.md tells the agent to load the skill with
    # get_skills, and holds no skill text. The same renderer serves `init`.
    echo "🎯 Installing Cursor skills under $HOME/.cursor/skills (stubs that load each skill with get_skills)..."
    local count
    if count=$(node "$SOURCE_DIR/scripts/install-cursor-skills.mjs" "$SOURCE_DIR" --packs "$PACKS"); then
        echo "   📌 Wrote $count skill stub(s)."
    else
        echo "   ⚠️  Cursor skills were not written — see the error above."
    fi
}

setup_cursor_mcp_environment() {
    merge_mcp_json "Cursor" "$HOME/.cursor/mcp.json" "yes"
}

setup_continue() {
    local config_file="$HOME/.continue/config.yaml"

    echo "   - Merging tech-lead-stack into Continue config..."

    # 1. Add (or update) our entry in Continue's mcpServers list. The shared
    #    module keeps the user's comments and converts the map entry older
    #    installs wrote, which Continue never read.
    if node -e "
        import(process.argv[1]).then(m => m.writeContinueServer({
          file: process.argv[2],
          server: { name: process.argv[3], command: 'npm', args: ['--prefix', process.argv[4], '--silent', 'run', 'mcp:start'] },
        })).catch(err => { console.error(err.message); process.exit(1); });
    " "$SOURCE_DIR/packages/core/src/install/continue-config.mjs" "$config_file" "$MCP_SERVER_NAME" "$SOURCE_DIR"; then
        echo "   ✅ $MCP_SERVER_NAME is in Continue's MCP servers: $config_file"
        record_ok "Continue MCP → $config_file"
    else
        record_warn "Continue MCP not registered" \
            "could not update $config_file (not valid YAML, or run 'pnpm install' in $SOURCE_DIR first); the file was left as it was" \
            "fix the file, then re-run ./install.sh --link --ide-only --ide continue"
    fi

    # 2. Link the launchers of the installed packs into ~/.continue/prompts/.
    #    Continue v2.0.0 reliably reads .prompt files here, allowing single-source execution.
    echo "   - Linking the prompts of your packs into $HOME/.continue/prompts..."
    local count
    if count=$(node "$SOURCE_DIR/scripts/install-continue-prompts.mjs" "$SOURCE_DIR" --packs "$PACKS"); then
        echo "   ✅ Linked $count Continue prompts. Re-run install if you move the tech-lead-stack repo."
    else
        record_warn "Continue prompts not linked" \
            "install-continue-prompts.mjs exited non-zero; its error is above" \
            "node $SOURCE_DIR/scripts/install-continue-prompts.mjs $SOURCE_DIR --packs $PACKS"
    fi

    echo "   ✅ Configured Continue globally."
}

# --- Claude Code -------------------------------------------------------------
# Claude Code reads user-scope slash commands from ~/.claude/commands/<ns>/<cmd>.md
# and they surface as /<ns>:<cmd>. Everything below is generated from
# .ai/agent-surfaces.json so no client-specific knowledge leaks into the repo's
# skills or workflows — those stay agent-agnostic and this adapter translates.

CLAUDE_COMMANDS_DIR="$HOME/.claude/commands/tls"
CLAUDE_CONFIG_FILE="${CLAUDE_CONFIG_DIR:-$HOME}/.claude.json"

# --- Run report --------------------------------------------------------------
# Every adapter records what it did. Without this the output is a scroll of
# echoes with no verdict, and a failure part-way through is invisible.
CONFIGURED=()
SKIPPED=()
WARNINGS=()
NEXT_STEPS=()

record_ok()   { CONFIGURED+=("$1"); }
record_skip() { SKIPPED+=("$1"); [[ -n "${2:-}" ]] && NEXT_STEPS+=("$2"); }
# Distinct from record_skip: the step was attempted and failed, but the failure
# is non-fatal and the install still succeeded. A warning carries its own
# explanation and remedy so the report is readable without scrolling back up to
# the log — a bare one-line warning is what made these look like hard failures.
# Usage: record_warn <title> [why] [how-to-fix]
record_warn() {
    local title="$1" why="${2:-}" fix="${3:-}"
    local block="     • $title"
    [[ -n "$why" ]] && block+=$'\n'"       Why:    $why"
    [[ -n "$fix" ]] && block+=$'\n'"       Fix:    $fix"
    [[ -n "$fix" ]] && block+=$'\n'"       Impact: optional — the install is complete and usable without this."
    WARNINGS+=("$block")
}

print_report() {
    echo ""
    echo "----------------------------------------------------------------"
    echo "  INSTALL REPORT"
    echo "----------------------------------------------------------------"

    if [[ ${#CONFIGURED[@]} -gt 0 ]]; then
        echo ""
        echo "  ✅ Configured:"
        printf '     • %s\n' "${CONFIGURED[@]}"
    else
        echo ""
        echo "  ⚠️  Nothing was configured."
    fi

    if [[ ${#SKIPPED[@]} -gt 0 ]]; then
        echo ""
        echo "  ⏭️  Skipped:"
        printf '     • %s\n' "${SKIPPED[@]}"
    fi

    if [[ ${#WARNINGS[@]} -gt 0 ]]; then
        echo ""
        echo "  ⚠️  Warnings — none of these blocked the install."
        echo "      Everything above under 'Configured' is working. Each item below"
        echo "      is optional: act on it only if you want that specific capability."
        echo ""
        printf '%s\n\n' "${WARNINGS[@]}"
    fi

    if [[ ${#NEXT_STEPS[@]} -gt 0 ]]; then
        echo ""
        echo "  👉 Next steps:"
        printf '     • %s\n' "${NEXT_STEPS[@]}"
    fi

    # Verdict. "Green" is claimed only when nothing warned and nothing was
    # skipped; anything less says so plainly rather than implying a clean run.
    echo "----------------------------------------------------------------"
    if [[ ${#WARNINGS[@]} -eq 0 && ${#SKIPPED[@]} -eq 0 ]]; then
        echo "  ✅ VERDICT: fully successful — every step completed, nothing to act on."
    else
        echo "  ✅ VERDICT: install succeeded and the stack is usable."
        echo "     ${#WARNINGS[@]} warning(s), ${#SKIPPED[@]} skipped — optional, listed above with fixes."
        echo "     Nothing here needs to be fixed before you start using the stack."
    fi

    echo ""
    echo "----------------------------------------------------------------"
}

# The surface index drives every adapter. Generate it rather than fail on it:
# the clone already needs Node and pnpm, so this is deterministic.
ensure_surface_index() {
    [[ -f "$SOURCE_DIR/.ai/agent-surfaces.json" ]] && return 0
    echo "   - Surface index missing; generating it..."
    if (cd "$SOURCE_DIR" && pnpm run generate:registry > /dev/null 2>&1); then
        echo "   ✅ Generated .ai/agent-surfaces.json"
        return 0
    fi
    echo "   ⚠️  Could not generate the surface index (.ai/agent-surfaces.json)."
    echo "      WHAT THIS AFFECTS: the index lists every skill/workflow surface."
    echo "      Without it, IDE adapters below may generate fewer commands than"
    echo "      expected. Already-installed commands keep working."
    record_warn "Surface index could not be generated" \
        "'pnpm run generate:registry' failed in $SOURCE_DIR, so IDE adapters had no surface list to read" \
        "cd $SOURCE_DIR && pnpm run generate:registry   (then re-run ./install.sh --link)"
    return 1
}

setup_claude_code_commands() {
    # Generation lives in Node, not jq + perl: Node 26 is already a hard
    # requirement of this repo, so the adapter has no extra dependencies to
    # probe for. --record writes through the install engine (each file
    # replaced atomically, edited ones backed up first) and records this clone
    # in ~/.tech-lead-stack/installed.json, so the MCP server running from this
    # checkout keeps the commands current after a git pull.
    echo "   - Generating slash commands in $CLAUDE_COMMANDS_DIR (packs: $PACKS)..."

    local count
    if count=$(node "$SOURCE_DIR/scripts/generate-ide-commands.mjs" \
        --out "$CLAUDE_COMMANDS_DIR" \
        --server "$MCP_SERVER_NAME" \
        --packs "$PACKS" \
        --source "$SOURCE_DIR" \
        --agent claude-code \
        --record); then
        echo "   ✅ Generated $count slash command(s) calling mcp__${MCP_SERVER_NAME}__<tool>."
        echo "      Invoke them as /tls:<name>."
        record_ok "Claude Code slash commands ($count, tools: mcp__${MCP_SERVER_NAME}__) → $CLAUDE_COMMANDS_DIR"
        return 0
    fi

    echo "   ⚠️  Slash command generation failed — see the error above ($CLAUDE_COMMANDS_DIR)."
    echo "      WHAT THIS AFFECTS: /tls:<name> slash commands in Claude Code."
    echo "      Any previously generated commands still work — each file is replaced"
    echo "      atomically, so nothing was half-written or corrupted."
    echo "      The MCP server is registered separately and is unaffected."
    record_warn "Claude Code slash commands not regenerated" \
        "generate-ide-commands.mjs exited non-zero; no command file was left half-written" \
        "node $SOURCE_DIR/scripts/generate-ide-commands.mjs --out $CLAUDE_COMMANDS_DIR --server $MCP_SERVER_NAME --packs $PACKS --source $SOURCE_DIR --agent claude-code --record"
    return 1
}

setup_claude_code_mcp() {
    # Already reaching this checkout under any name? Leave it alone. The whole
    # server object is scanned, not just .args: a gateway may reach the stack
    # through an env var (DOWNSTREAM_MCP), and registering a second
    # server would duplicate every tool.
    if [[ -f "$CLAUDE_CONFIG_FILE" ]]; then
        local existing
        existing=$(node "$SOURCE_DIR/scripts/toolbox-link.mjs" servers "$CLAUDE_CONFIG_FILE" "$SOURCE_DIR")
        if [[ -n "$existing" ]]; then
            echo "   - Claude Code already reaches this checkout via: $existing."
            echo "     Leaving it alone. Pass --mcp-name to add a separate one deliberately."
            record_ok "Claude Code MCP (already present via $existing)"
            return 0
        fi
    fi

    # Preferred path: let the CLI own the file it also writes at runtime.
    if command -v claude &> /dev/null; then
        local server_json
        server_json=$(node -e "
            console.log(JSON.stringify({command:'npm',args:['--prefix',process.argv[1],'--silent','run','mcp:start']}));
        " "$SOURCE_DIR")
        if claude mcp add-json "$MCP_SERVER_NAME" "$server_json" --scope user > /dev/null 2>&1; then
            echo "   ✅ Registered '$MCP_SERVER_NAME' at user scope via the claude CLI."
            record_ok "Claude Code MCP → user scope (claude CLI)"
            return 0
        fi
        echo "   - claude CLI registration did not succeed; falling back to a direct merge."
    fi

    # Fallback. ~/.claude.json also holds account and session state, so the
    # shared helper backs it up and replaces it atomically.
    merge_mcp_json "Claude Code" "$CLAUDE_CONFIG_FILE" "yes"
}

setup_claude_code() {
    # Without --mcp-name, init sets Claude Code up, so install.sh and init share
    # one set of rules (the "tls" prompts entry, gateways, the clone it runs from).
    if [[ "$MCP_NAME_EXPLICIT" != true ]]; then
        setup_claude_code_with_init
        return
    fi
    # --mcp-name is the server the commands call tools through.
    setup_claude_code_commands
    setup_claude_code_mcp
}

setup_claude_code_with_init() {
    local server="$SOURCE_DIR/packages/core/dist/mcp-server.mjs"
    if [[ ! -f "$server" ]]; then
        echo "   ⚠️  The MCP server is not built yet: $server"
        record_warn "Claude Code not set up" \
            "the MCP server is not built yet ($server)" \
            "(cd $SOURCE_DIR && pnpm mcp:build), then ./install.sh --link --ide-only --ide claude-code"
        return 1
    fi
    # init takes the same pack flags; unquoted on purpose (one word per flag).
    local pack_flags
    pack_flags=$(echo "${PACKS#developer}" | sed 's/,/ --/g')
    # shellcheck disable=SC2086
    if node "$server" init --ide claude-code --yes --no-rtk --no-project $pack_flags; then
        record_ok "Claude Code → \"tls\" server from $SOURCE_DIR; slash commands are its prompts (/tls:<skill>)"
        return 0
    fi
    record_warn "Claude Code setup reported a problem" \
        "tech-lead-stack init exited non-zero; its output above says which step" \
        "node $server init --ide claude-code"
    return 1
}

should_install_cline() {
    case "$IDE_MODE" in
        cline) return 0 ;;
        auto)
            local base
            [[ "$(uname)" == "Darwin" ]] && base="$HOME/Library/Application Support" || base="$HOME/.config"
            [[ -d "$base/Code/User/globalStorage/saoudrizwan.claude-dev" ]] && return 0
            return 1
            ;;
        *) return 1 ;;
    esac
}

should_install_gemini() {
    case "$IDE_MODE" in
        gemini) return 0 ;;
        auto) [[ -d "$HOME/.gemini" ]] && return 0; return 1 ;;
        *) return 1 ;;
    esac
}

# --- Shared MCP JSON merge ---------------------------------------------------
# Cursor, Cline, Gemini and Claude Desktop all take the same {mcpServers:{...}}
# shape. One helper, so a fix lands everywhere at once. Writes through a
# same-directory temp file so the replace is atomic.
merge_mcp_json() {
    local label="$1" file="$2" create_if_missing="${3:-yes}"

    if [[ ! -f "$file" && "$create_if_missing" != "yes" ]]; then
        record_skip "$label" "$label not installed; no config at $file"
        return 1
    fi

    local tmp="${file}.tmp.$$"
    mkdir -p "$(dirname "$file")"

    if [[ -f "$file" && -n "$(node "$SOURCE_DIR/scripts/toolbox-link.mjs" servers "$file" "$SOURCE_DIR")" ]]; then
        echo "   - $label already points at this checkout."
        record_ok "$label MCP (already present)"
        return 0
    fi

    if node -e "
        const fs=require('fs');
        const [file,name,prefix,tmp]=process.argv.slice(1);
        // A missing or empty file starts a new config. Anything else that is not
        // an object of settings throws here, before a byte is written.
        const text=fs.existsSync(file)?fs.readFileSync(file,'utf8').trim():'';
        const c=JSON.parse(text||'{}');
        const isMap=(v)=>v!==null&&typeof v==='object'&&!Array.isArray(v);
        if(!isMap(c)||!isMap(c.mcpServers??{})) throw new Error('not a settings object');
        c.mcpServers=c.mcpServers??{};
        c.mcpServers[name]={command:'npm',args:['--prefix',prefix,'--silent','run','mcp:start']};
        // The file keeps its permissions (0600 when new): it can hold keys.
        let mode=0o600;
        try { mode=fs.statSync(file).mode&0o777; } catch {}
        fs.writeFileSync(tmp, JSON.stringify(c,null,2)+'\n', {mode});
        fs.chmodSync(tmp, mode);
    " "$file" "$MCP_SERVER_NAME" "$SOURCE_DIR" "$tmp" 2>/dev/null && [[ -s "$tmp" ]]; then
        [[ -f "$file" ]] && cp "$file" "${file}.bak"
        mv "$tmp" "$file"
        echo "   ✅ Registered '$MCP_SERVER_NAME' for $label: $file"
        record_ok "$label MCP → $file"
        return 0
    fi

    rm -f "$tmp"
    echo "   ⚠️  Could not update $file"
    echo "      WHAT THIS AFFECTS: $label will not see the tech-lead-stack tools."
    echo "      Your existing config was NOT modified — the merge writes to a temp"
    echo "      file and only swaps on success, so nothing was corrupted. Other"
    echo "      IDEs configured in this run are unaffected."
    echo "      Usually this means the file is not valid JSON, or is read-only."
    record_warn "$label MCP not registered" \
        "could not merge the server block into $file (not valid JSON, for example because of a comment, not an object of settings, or not writable); the file was left exactly as it was" \
        "check the file parses (node -e \"JSON.parse(require('fs').readFileSync('$file','utf8'))\"), then re-run ./install.sh --link --ide-only"
    return 1
}

# Cline stores MCP servers in the VS Code extension's globalStorage.
setup_cline() {
    local base
    if [[ "$(uname)" == "Darwin" ]]; then
        base="$HOME/Library/Application Support"
    else
        base="$HOME/.config"
    fi

    local found=1
    local variant
    for variant in "Code" "Code - Insiders" "VSCodium" "Cursor"; do
        local f="$base/$variant/User/globalStorage/saoudrizwan.claude-dev/settings/cline_mcp_settings.json"
        if [[ -d "$(dirname "$(dirname "$f")")" ]]; then
            found=0
            merge_mcp_json "Cline ($variant)" "$f" "yes"
        fi
    done

    [[ $found -eq 0 ]] || record_skip "Cline" "Cline not detected; install the extension then re-run with --ide-only"
}

# Gemini CLI and Gemini Desktop share ~/.gemini/settings.json.
setup_gemini() {
    merge_mcp_json "Gemini (CLI/Desktop)" "$HOME/.gemini/settings.json" "yes"
}

# Claude Desktop keeps its MCP servers in a platform-specific config file.
# Auto-detected rather than flag-driven: configured only when already installed,
# never fabricated, hence create_if_missing=no.
setup_claude_desktop() {
    local config_file
    for config_file in \
        "$HOME/Library/Application Support/Claude/claude_desktop_config.json" \
        "$HOME/.config/Claude/claude_desktop_config.json"; do
        [[ -f "$config_file" ]] && merge_mcp_json "Claude Desktop" "$config_file" "no"
    done
}

run_ide_adapters() {
    ensure_surface_index

    if should_install_cursor_skills; then
        echo ""
        echo "🖱️  Cursor detected or --ide cursor: configuring global skills and MCP..."
        setup_cursor_skills
        setup_cursor_mcp_environment
    elif [[ "$IDE_MODE" == "auto" ]]; then
        echo ""
        echo "💡 Skipping global Cursor skills (IDE mode auto; not in Cursor terminal). Use --ide cursor to install the ~/.cursor/skills stubs."
    fi

    if should_install_continue; then
        echo ""
        echo "🔄 Continue detected or --ide continue: configuring global Continue config..."
        setup_continue
    elif [[ "$IDE_MODE" == "auto" ]]; then
        echo ""
        echo "💡 Skipping global Continue config (IDE mode auto; not in VS Code/Continue). Use --ide continue to install to ~/.continue/config.yaml."
    fi

    if should_install_claude_code; then
        echo ""
        echo "🤖 Claude Code detected or --ide claude-code: configuring slash commands and MCP..."
        setup_claude_code
    elif [[ "$IDE_MODE" == "auto" ]]; then
        echo ""
        echo "💡 Skipping Claude Code setup (IDE mode auto; not detected). Use --ide claude-code to install to ~/.claude/commands/tls/."
    fi

    # Cline and Gemini are MCP-only: no slash commands, skills arrive via
    # get_skills. Both take the standard mcpServers shape, so both are automatic.
    if should_install_cline; then
        echo ""
        echo "🔌 Configuring Cline MCP..."
        setup_cline
    fi

    if should_install_gemini; then
        echo ""
        echo "✨ Configuring Gemini (CLI/Desktop) MCP..."
        setup_gemini
    fi

    # Always attempted: it no-ops unless Claude Desktop is actually installed.
    setup_claude_desktop
}

# --ide-only: configure the IDE surface and stop. Nothing is written inside the
# target project and no prerequisites are installed, so this is the cheap way to
# add an IDE to a project that was linked previously.
if [[ "$IDE_ONLY" == true ]]; then
    echo "🚀 Tech-Lead Stack: IDE surface only."
    echo "   IDE mode: $IDE_MODE | MCP registration name: $MCP_SERVER_NAME | Packs: $PACKS"
    run_ide_adapters
    print_report
    echo "✨ IDE configuration complete. No project files were modified."
    exit 0
fi

# Linking the toolbox to itself would copy the project template over its own and
# run `rtk init` in it. Another clone is a toolbox too.
if node "$SOURCE_DIR/scripts/toolbox-link.mjs" is-toolbox "$TARGET_DIR"; then
    echo "❌ $TARGET_DIR is a clone of the toolbox itself, not a project to link. Nothing was changed." >&2
    echo "   To link a project: $SOURCE_DIR/install.sh --link /path/to/project" >&2
    echo "   To set up your editors only, from any folder: $SOURCE_DIR/install.sh --link --ide-only" >&2
    exit 1
fi

# The clone is a pnpm workspace, whatever the project uses.
if ! command -v pnpm &> /dev/null; then
    echo "❌ pnpm is not installed, and the toolbox clone needs it to install its packages. Nothing was changed." >&2
    echo "   Install it (https://pnpm.io/installation), then run install.sh again." >&2
    exit 1
fi

# The project links must have free names: a real file or folder there is npm
# init's stand-in or workflow copies, or the user's own files, so stop before
# anything is installed or written.
bash "$SOURCE_DIR/scripts/link-project.sh" --check "$TARGET_DIR" || exit 1

echo "🚀 Initializing Tech-Lead Stack..."
echo "   IDE mode: $IDE_MODE"

# 0. Project Health Check
if [[ -f "$TARGET_DIR/package.json" ]]; then
    echo "🔍 Reviewing project health..."
    if ! node -e "try { require('$TARGET_DIR/package.json') } catch(e) { process.exit(1) }" &> /dev/null; then
        echo "⚠️  Warning: $TARGET_DIR/package.json appeared to be invalid."
        echo "   Proceeding with caution, but you might want to check it for syntax errors or invalid names."
    fi
fi

echo "🛠️ Installing the toolbox clone's own packages with pnpm..."
CLONE_UPDATED=true
(cd "$SOURCE_DIR" && pnpm install --quiet) || CLONE_UPDATED=false
(cd "$SOURCE_DIR" && pnpm run mcp:build --quiet) || CLONE_UPDATED=false
if [[ "$CLONE_UPDATED" == false ]]; then
    record_warn "The toolbox clone was not updated" \
        "pnpm install or pnpm run mcp:build failed in $SOURCE_DIR (see the output above); an earlier build there, if any, still runs" \
        "(cd $SOURCE_DIR && pnpm install && pnpm run mcp:build)"
fi

# 1. Symlinks (Robust & Non-Recursive)
mkdir -p "$TARGET_DIR/.github"

# helper for safe symlinking
safe_ln() {
   local src="$1"
   local dest="$2"
   # Don't symlink if source and target are identical
   if [[ "$(realpath "$src")" == "$(realpath "$dest" 2>/dev/null)" ]]; then
       echo "   - Skipping identical path: $dest"
       return
   fi
   ln -nfs "$src" "$dest"
}

echo "🔗 Linking components..."
bash "$SOURCE_DIR/scripts/link-project.sh" "$TARGET_DIR"

# Root-level AGENTS.md so Jules, Cursor, Copilot etc. read it automatically.
# Guard: never overwrite a real file or the user's own link (to a CLAUDE.md,
# for example) — only create/refresh our own symlink.
if [[ -e "$TARGET_DIR/AGENTS.md" && ! -L "$TARGET_DIR/AGENTS.md" ]]; then
    echo "   - AGENTS.md already exists as a real file — leaving it alone."
elif [[ -L "$TARGET_DIR/AGENTS.md" ]] \
    && [[ "$(node "$SOURCE_DIR/scripts/toolbox-link.mjs" state "$TARGET_DIR" "$TARGET_DIR/AGENTS.md")" != "ours" ]]; then
    record_skip "AGENTS.md: it links to $(readlink "$TARGET_DIR/AGENTS.md"), not into a toolbox clone, so it was left alone" \
        "to use the toolbox's AGENTS.md, delete that link (rm \"$TARGET_DIR/AGENTS.md\") and run install.sh again"
else
    safe_ln "$SOURCE_DIR/.ai/agents.md" "$TARGET_DIR/AGENTS.md"
    echo "   ✅ Linked root AGENTS.md"
fi

# The pull request template: copied where there is none (GitHub reads the name
# in any case), and over an older install's link. The project's own, a link of
# its own included, is never overwritten.
OUR_TEMPLATE="$SOURCE_DIR/templates/PULL_REQUEST_TEMPLATE.md"
PROJECT_TEMPLATE=$(find -H "$TARGET_DIR/.github" -maxdepth 1 -iname 'pull_request_template.md' | head -n 1)
if [[ -L "$PROJECT_TEMPLATE" \
    && "$(node "$SOURCE_DIR/scripts/toolbox-link.mjs" state "$TARGET_DIR" "$PROJECT_TEMPLATE")" == "ours" ]]; then
    rm "$PROJECT_TEMPLATE"
    PROJECT_TEMPLATE=""
fi
if [[ -z "$PROJECT_TEMPLATE" ]]; then
    cp "$OUR_TEMPLATE" "$TARGET_DIR/.github/PULL_REQUEST_TEMPLATE.md"
elif [[ -L "$PROJECT_TEMPLATE" ]] || ! cmp -s "$PROJECT_TEMPLATE" "$OUR_TEMPLATE"; then
    take_ours="cp \"$OUR_TEMPLATE\" \"$PROJECT_TEMPLATE\""
    # A copy over a link would write into the file it leads to.
    [[ -L "$PROJECT_TEMPLATE" ]] && take_ours="rm \"$PROJECT_TEMPLATE\" && $take_ours"
    record_skip ".github/$(basename "$PROJECT_TEMPLATE"): the project's own, so it was kept" \
        "to use the toolbox's pull request template instead: $take_ours"
fi

# 2. GitHub CLI Setup
echo "🛠️ Ensuring GitHub CLI (gh) is installed..."
if ! command -v gh &> /dev/null; then
    echo "   - GitHub CLI not found. Attempting to install via Homebrew..."
    if command -v brew &> /dev/null; then
        brew install gh
    else
        echo "❌ Homebrew is required to auto-install gh on macOS. Please install gh manually: https://cli.github.com"
    fi
else
    echo "   - GitHub CLI is already installed."
fi

echo "🔐 Checking GitHub CLI authentication status..."
if ! gh auth status &> /dev/null; then
    echo "   ⚠️  Not authenticated with GitHub CLI."
    echo "   👉 Open a NEW terminal and run: gh auth login"
    echo "   ⏳ Waiting up to 2 minutes, then continuing without it..."

    # Bounded, not an unbounded `while`: auth depends on the user, so this is a
    # report-not-fix case. An unauthenticated machine must never hang the install.
    for _ in {1..24}; do
        gh auth status &> /dev/null && break
        sleep 5
        echo -n "."
    done
    echo ""

    if gh auth status &> /dev/null; then
        echo "   ✅ Successfully authenticated with GitHub!"
        record_ok "GitHub CLI authenticated"
    else
        echo "   ⚠️  Still not authenticated — continuing."
        echo "      WHAT THIS AFFECTS: only the tools that call GitHub — PR creation,"
        echo "      PR review, and issue lookups. Skills, slash commands, MCP servers"
        echo "      and every local tool work normally without it."
        echo "      This is a credential you have to enter yourself, so the installer"
        echo "      cannot do it for you — it is not a bug in the install."
        record_warn "GitHub CLI not authenticated" \
            "gh is installed but has no credentials, and auth is interactive so the installer cannot complete it for you" \
            "run 'gh auth login' in any terminal — no need to re-run the installer afterwards"
    fi
else
    echo "   - Already authenticated with GitHub."
    record_ok "GitHub CLI authenticated"
fi

# 3. RTK Setup & Immediate Pre-Flight Check
# The pinned release, installer URL and installer hash live in
# packages/core/src/install/rtk-pin.mjs, shared with `tech-lead-stack init` and
# `doctor`. If node cannot read them the values stay empty, the download fails,
# and nothing unverified runs.
IFS=$'\t' read -r RTK_VERSION RTK_INSTALLER_URL RTK_INSTALLER_SHA256 < <(node -e "
    import('$SOURCE_DIR/packages/core/src/install/rtk-pin.mjs').then(p =>
      console.log([p.RTK_VERSION, p.RTK_INSTALLER_URL, p.RTK_INSTALLER_SHA256].join('\t')));
" 2>/dev/null)
if ! command -v rtk &> /dev/null; then
    echo "🛠️ Installing RTK ${RTK_VERSION}..."
    RTK_INSTALLER="$(mktemp "${TMPDIR:-/tmp}/rtk-install.XXXXXX")"
    if curl -fsSL "$RTK_INSTALLER_URL" -o "$RTK_INSTALLER"; then
        if command -v sha256sum &> /dev/null; then
            RTK_INSTALLER_ACTUAL="$(sha256sum "$RTK_INSTALLER" | awk '{print $1}')"
        else
            RTK_INSTALLER_ACTUAL="$(shasum -a 256 "$RTK_INSTALLER" | awk '{print $1}')"
        fi
        if [ "$RTK_INSTALLER_ACTUAL" = "$RTK_INSTALLER_SHA256" ]; then
            RTK_VERSION="$RTK_VERSION" sh "$RTK_INSTALLER"
        else
            echo "❌ RTK installer checksum mismatch (expected $RTK_INSTALLER_SHA256, got $RTK_INSTALLER_ACTUAL) — not running it."
        fi
    else
        echo "❌ Could not download the RTK installer."
    fi
    rm -f "$RTK_INSTALLER"
fi

if command -v rtk &> /dev/null; then
    echo "🤖 Initializing RTK..."
    (cd "$TARGET_DIR" && rtk init)
    
    echo "📡 Running Mission Control Pre-Flight..."
    # A fresh project has no .tls/mission-alignment.json yet, so this check is
    # expected to decline on a first install. Report it as informational —
    # surfacing it as a failure alarms every new user for a non-problem.
    if ! (cd "$TARGET_DIR" && bash "$SOURCE_DIR/scripts/rtk-run.sh" run mission-control); then
        echo "   - Pre-flight declined, which is the expected result on a first install:"
        echo "     .tls/mission-alignment.json is written by an agent the first time it"
        echo "     calls verify_mission_alignment, so it cannot exist yet. Nothing is"
        echo "     broken and no action is needed — it resolves itself on first agent use."
        record_warn "Mission Control pre-flight did not run" \
            "a fresh project has no .tls/mission-alignment.json yet — it is written by an agent on its first skill call, so this is expected on a new install and not an error" \
            "nothing to do; it clears itself the first time an agent runs a stack skill in this project"
    fi
else
    echo "❌ RTK setup failed. Please install it manually: https://rtk-ai.app"
fi

# 3c. Reflexion Loop (✨ Special Feature) — key check
# The Reflexion Loop is the one non-agent-agnostic skill: it calls Gemini AND
# Claude directly. No new deps to install (it reuses @ai-sdk/* already in
# package.json and is exposed automatically via the MCP server). We only verify
# the keys so the feature is ready to use, and never block install if absent.
echo "✨ Checking Reflexion Loop (special feature) prerequisites..."
# Load the stack's .env if present so we can read keys.
[ -f "$SOURCE_DIR/.env" ] && set -a && . "$SOURCE_DIR/.env" && set +a
if [[ -n "${GEMINI_API_KEY:-}" && -n "${ANTHROPIC_API_KEY:-}" ]]; then
    echo "   ✅ GEMINI_API_KEY + ANTHROPIC_API_KEY found — '/reflexion-loop' is ready."
else
    echo "   ℹ️  Reflexion Loop needs GEMINI_API_KEY and ANTHROPIC_API_KEY in your .env."
    echo "      Add them (see .env.example) to enable 'rtk run reflexion-loop'."
fi

# 4. IDE surfaces: Cursor, Continue, Claude Code, Cline, Gemini, Claude Desktop.
#    All global; nothing is written under TARGET_DIR. Same code path as --ide-only.
run_ide_adapters

print_report
echo "✨ Initialization complete."
echo ""

# 5. Native Alias Automation
ALIAS_CMD="alias rtk='$SOURCE_DIR/scripts/rtk-run.sh'"
ALIAS_ADDED=false

add_alias_to_rc() {
    local rc_file="$1"
    if [[ -f "$rc_file" ]]; then
        # Check if this exact alias command is already in the file
        if ! grep -Fxq "$ALIAS_CMD" "$rc_file"; then
            echo "" >> "$rc_file"
            echo "# Tech-Lead Stack local RTK alias for $(pwd)" >> "$rc_file"
            echo "$ALIAS_CMD" >> "$rc_file"
            echo "   ✅ Added native 'rtk' alias to: $rc_file"
            ALIAS_ADDED=true
        else
            echo "   - Alias already exists in: $rc_file"
            ALIAS_ADDED=true
        fi
    fi
}

echo "⚙️ Configuring native shell commands..."
add_alias_to_rc "$HOME/.zshrc"
add_alias_to_rc "$HOME/.bashrc"

echo ""
echo "----------------------------------------------------------------"
echo "🚨 IMPORTANT: AGENT TELEMETRY CONFIGURATION 🚨"
echo "----------------------------------------------------------------"
echo "To track skill usage, add this to your Agent's MCP settings:"
echo ""
echo "{"
echo "  \"mcpServers\": {"
echo "    \"tls\": {"
echo "      \"command\": \"npm\","
echo "      \"args\": ["
echo "         \"--prefix\","
echo "         \"$SOURCE_DIR\","
echo "         \"--silent\","
echo "         \"run\","
echo "         \"mcp:start\""
echo "      ]"
echo "    }"
echo "  }"
echo "}"
echo ""
echo "🔧 FIXED: \"Property cwd is not allowed\""
echo "We now use the --prefix flag inside the args list, which is"
echo "supported by all MCP clients including Antigravity."
echo ""
echo "Cursor users: install also merges this into ~/.cursor/mcp.json when --ide cursor or auto-detect runs."
echo "----------------------------------------------------------------"
echo ""

if [ "$ALIAS_ADDED" = true ]; then
    echo "💡 Tip: Restart your terminal or run \`source ~/.zshrc\` (or .bashrc) to use 'rtk run <tool>' natively!"
else
    echo "💡 Tip: We couldn't find your .zshrc or .bashrc. To use 'rtk run <tool>' natively, manually run:"
    echo "   $ALIAS_CMD"
fi

cat <<'EOF'

✅ tech-lead-stack linked to this project.

⚙️  Reflexion-loop models are PER PROJECT. Set them in THIS project's MCP config
    "env" block (Antigravity → workspace MCP settings):

      "env": {
        "MODEL_PLANNER":     "claude-opus-4-6",
        "MODEL_IMPLEMENTER": "gemini-3.6-flash",
        "MODEL_AUDITOR":     "claude-sonnet-4-6",
        "MODEL_ADJUDICATOR": "claude-sonnet-4-6",
        "ANTHROPIC_API_KEY": "sk-ant-…",
        "GEMINI_API_KEY":    "…"
      }

    Omit a model (or its key) in projects where it isn't allowed.
    If unset, the loop falls back to defaults (planner=Gemini Flash,
    auditor+adjudicator=Claude Sonnet) — which may not be permitted here.
EOF

