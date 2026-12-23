#!/bin/bash
# install.sh --link runs this:  scripts/link-project.sh [--check] <project>
# It links only what runs from the project: .ai/rtk-run, .ai/policies and
# .ai/hooks (read there by stack tools and the MCP server) and .agents (the
# command stubs). Never a skill folder: skills load only through get_skills.
# The rest of the project's .ai, its own skills included, is left alone; an
# older install's link of the whole .ai is replaced. --check changes nothing:
# it stops when a real file or folder, or a link that is not to this clone,
# holds one of those names.
set -euo pipefail
check=false
[[ "${1:-}" == --check ]] && { check=true; shift; }
src=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)
dest=${1:-}
[[ -n "$dest" && -d "$dest" ]] || { echo "❌ ${dest:-(no path)} is not a folder: give the path of an existing project." >&2; exit 1; }
names=(.ai/rtk-run .ai/policies .ai/hooks .agents)

[[ "$(cd "$dest" && pwd -P)" == "$src" ]] && { echo "   - Skipping the toolbox clone itself"; exit 0; }

blocked=false
for name in .ai "${names[@]}"; do
    path="$dest/$name"
    # Inside an older install's .ai link: that link is replaced.
    [[ "$name" == .ai/* && -L "$dest/.ai" ]] && continue
    if [[ -L "$path" ]]; then
        # This clone's own link (an older install's or this script's) is replaced.
        [[ "$(realpath "$path" 2>/dev/null)" == "$(realpath "$src/$name")" ]] && continue
        echo "❌ $path links to $(readlink "$path"), not to this clone; move it away if it is yours, then run install.sh again." >&2
        echo "   Why: install.sh links $name to $src/$name and would replace your link. Nothing was changed." >&2
        blocked=true
        continue
    fi
    [[ -e "$path" ]] || continue
    # A real .ai folder is the project's own: the links go inside it.
    [[ "$name" == .ai && -d "$path" ]] && continue
    kind=folder; [[ -d "$path" ]] || kind=file
    what="stand-in"; [[ "$name" == .agents ]] && what="workflow copies"
    why="the link would land inside it ($name/${name##*/})"; [[ "$kind" == file ]] && why="ln -f would delete the file"
    echo "❌ $path is a real $kind (npm init's $what or your own files); move out any files you want to keep, remove it, then run install.sh again." >&2
    echo "   Why: install.sh links $name to $src/$name; over a real $kind, $why. Nothing was changed." >&2
    blocked=true
done
[[ "$blocked" == true ]] && exit 1
[[ "$check" == true ]] && exit 0

# The guard above let through only this clone's own .ai link.
[[ -L "$dest/.ai" ]] && rm "$dest/.ai"
mkdir -p "$dest/.ai"
for name in "${names[@]}"; do
    ln -nfs "$src/$name" "$dest/$name"
done
