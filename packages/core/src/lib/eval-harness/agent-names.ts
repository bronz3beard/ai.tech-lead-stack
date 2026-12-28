/**
 * Agent commands whose first word is a name, in a file that is not parsed:
 * `subprocess.run([AGENT, "-p", q])`. Pure.
 */
import { isAgent, PROMPT_ARGS, STARTS } from './agent-clis';
import type { Lexed } from './lex';
import { bracketsAround } from './named-hosts';

/** So many names are looked up in one file, and so many are shown. */
const MAX_NAMES = 50;
const MAX_SHOWN = 5;
/** The first item of a list or of a call: `agent`, `agents[0]`, `config.bin`. */
const FIRST =
  /^\s*\$?([A-Za-z_]\w{0,80})((?:\[[^\]\n]{0,40}\]|(?:\.|->)\w{1,40})*)\s*,/;

/** The texts that `name` is set to. */
const textsOf = (name: string, uncommented: string) =>
  [
    ...uncommented.matchAll(
      new RegExp(
        `(?<![\\w.])${name}\\b\\s{0,9}(?::[^=\\n]{0,80})?:?=(?!=)\\s{0,9}["']([^"'\\n]{1,80})["']`,
        'g'
      )
    ),
  ].map((m) => m[1]);

/** `found`: where a command starts, and its agent. `unread`: the names that may
 * be one of the agents that the file writes. */
export function namedCommands({ code, uncommented, strings }: Lexed): {
  found: { at: number; text: string }[];
  unread: string[];
} {
  const asks = strings.filter((s) => PROMPT_ARGS.has(s.text));
  const names = new Map<string, string[]>();
  const found: { at: number; text: string }[] = [];
  const unread = new Set<string>();
  for (const open of new Set(bracketsAround(code, asks).values())) {
    const first = FIRST.exec(code.slice(open + 1, open + 250));
    if (open < 0 || !first) continue;
    const [, name, part] = first;
    if (!names.has(name) && names.size < MAX_NAMES)
      names.set(name, part ? [] : textsOf(name, uncommented));
    const texts = names.get(name) ?? [];
    const agent = texts.find(isAgent);
    if (agent) found.push({ at: open + 1, text: agent });
    else if (!texts.length) unread.add(`${name}${part}`);
  }
  const isNamed = strings.some((s) => isAgent(s.text)) && STARTS.test(code);
  return { found, unread: isNamed ? [...unread].slice(0, MAX_SHOWN) : [] };
}
