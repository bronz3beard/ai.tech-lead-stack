/**
 * The settings that may keep a Python test from the AI call: the product leaves
 * before it with `if os.getenv("AI_OFF"): return ""`. Pure.
 */
import { type pythonFilled, SETS } from './python-filled';
import type { pythonGuards } from './python-guards';
import { oncePer, type Part, type pythonParts } from './python-parts';
import type { Statement } from './python-uses';

/** A setting, and whether it has to be there for the call. */
interface Switch {
  name: string;
  isOn: boolean;
}

/** `os.getenv("AI_OFF")`, `settings.AI_OFF`, `config["AI_OFF"]` */
const SETTING =
  /\b(?:getenv\s*\(|environ\s*(?:\.\s*get\s*\(|\[)|config\s*(?:\.\s*get\s*)?[([])\s*["']|\b(?:settings|config|cfg|conf|get_settings\(\s*\)|get_config\(\s*\))\s*\.\s*(?!get\b)(\w+)(?!\s*[.(\w])/i;
const CONDITION = /^\s*(?:el)?if\b([\s\S]*):\s*$/;
/** `if not on:`, `if on is None:`, `if mode != "live":` */
const IS_NOT = /^\s*not\b|\bis\s+None\b|!=/;

export function pythonSwitches({
  parts: names,
  filled: { bodyOf },
  guards: { isWay, leadsIn },
}: {
  parts: ReturnType<typeof pythonParts>;
  filled: ReturnType<typeof pythonFilled>;
  guards: ReturnType<typeof pythonGuards>;
}) {
  /** The setting that some code reads. */
  const settingIn = (part: Part, code: string, at: number): string | null => {
    const m = SETTING.exec(code);
    if (!m) return null;
    const from = at + m.index + m[0].length;
    const line = { at: from - 1, text: code.slice(from - at - 1) };
    return m[1] ?? names.textsIn(part, line)[0]?.text ?? null;
  };
  /** The settings with which a function leaves before it asks the model. */
  const switchesIn = oncePer((part: Part): Switch[] => {
    const found: Switch[] = [];
    const locals = new Map<string, string>();
    const settingOf = (code: string, at: number): string | null => {
      const own = settingIn(part, code, at);
      if (own) return own;
      for (const word of code.match(/(?<![.\w])[A-Za-z_]\w*/g) ?? []) {
        const known = locals.get(word);
        if (known) return known;
        const [value, ...others] = names.resolve(part, word)?.parts ?? [];
        if (value?.kind !== 'value' || others.length > 0) continue;
        for (const line of value.lines) {
          const given = settingIn(value, line.text, line.at);
          if (given) return given;
        }
      }
      return null;
    };
    /** Whether the call is behind these statements, not in one of them. */
    const read = (body: readonly Statement[]): boolean => {
      const last = body.findLastIndex((s) => leadsIn(part, [s]));
      for (const [i, { word, line, body: inside }] of body.entries()) {
        const { at, text } = line;
        const [, name, value] = SETS.exec(text) ?? [];
        const given = name && settingIn(part, value, at + text.indexOf(value));
        if (given) locals.set(name, given);
        const code = CONDITION.exec(text)?.[1];
        const setting = code && settingOf(code, at + text.indexOf(code));
        if (setting) {
          const isNot = IS_NOT.test(code);
          const doesLead = leadsIn(part, inside);
          const leaves = inside.some((s) => /^\s*return\b/.test(s.line.text));
          if (doesLead !== last > i && (doesLead || leaves))
            found.push({ name: setting, isOn: doesLead !== isNot });
        }
        if (word && !read(inside)) return false;
        if (isWay(part, line)) return false;
      }
      return true;
    };
    read(bodyOf(part));
    return found;
  });

  return switchesIn;
}
