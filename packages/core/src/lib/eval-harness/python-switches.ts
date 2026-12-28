/**
 * Whether a setting may keep a Python test from the AI call: the product leaves
 * before it with `if os.getenv("AI_OFF"): return ""`, and nothing in the test
 * shows that the model was asked or that the setting is right. Pure.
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
/** What a test sees of the model that it replaces. */
const WAS_ASKED =
  /\bassert_(?:called|awaited|any_call|any_await|has_calls|has_awaits)\w*|\.\s*(?:called|awaited|call_count|await_count|call_args\w*|await_args\w*|mock_calls|calls|requests)\b/;
/** `client.create.return_value = answer`, `Mock(text=answer)` */
const STANDS_IN = /\b(?:return_value|side_effect|\w*Mock|SimpleNamespace)\b/;
/** A name that stands for a value of the test: `answer`. */
const VALUE =
  /(?<![.\w])(?!(?:None|and|as|assert|await|else|for|if|in|is|lambda|not|or|with)\b)[A-Za-z_]\w*(?!\w|\s*[.(=])/g;
const ASSERTS = /^\s*(?:assert\b|self\s*\.\s*assert)/;
/** Takes a setting away, or gives it nothing. */
const TURNS_OFF =
  /\b(?:delenv|pop|del|False|None)\b|["']\s*["']|["'](?:0|false|no|off)["']/i;

/** More of them no person wrote. */
const MAX_SETTINGS = 20;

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

  /** Whether the lines of a test show that the model answered: they look at its
   * stand-in, or want something that the stand-in says. */
  const sawModel = (own: readonly Part[]): boolean => {
    const wanted = new Set<string>();
    const said: string[] = [];
    /** The names of the values in a stand-in. */
    const given = new Set<string>();
    const named: string[] = [];
    for (const part of own)
      for (const line of part.lines) {
        if (WAS_ASKED.test(line.text)) return true;
        const values = line.text.match(VALUE) ?? [];
        if (STANDS_IN.test(line.text)) for (const v of values) given.add(v);
        if (ASSERTS.test(line.text)) named.push(...values);
        const texts = names.textsIn(part, line).map((t) => t.text.trim());
        if (!ASSERTS.test(line.text)) said.push(...texts);
        else for (const text of texts) if (text) wanted.add(text);
      }
    const all = said.join('\n');
    return (
      named.some((name) => given.has(name)) ||
      [...wanted].some((text) => text.length > 2 && all.includes(text))
    );
  };
  const isRight = (own: readonly Part[], { name, isOn }: Switch): boolean => {
    const said = name.replace(/\W/g, '\\$&');
    const word = new RegExp(`(?<!\\w)${said}(?!\\w)`, 'i');
    return own.some((part) =>
      part.lines.some((line) => {
        const texts = names.textsIn(part, line);
        const isNamed =
          word.test(line.text) || texts.some((t) => word.test(t.text));
        if (!isNamed) return false;
        const all = texts.map((t) => `"${t.text}"`).join();
        const code = line.text.replace(/["']\s*["']|\braising\s*=\s*\w+/g, '');
        return isOn !== TURNS_OFF.test(`${code} ${all}`);
      })
    );
  };
  /** For what runs with a test: its own code, and the product on the way. */
  return (own: readonly Part[], onTheWay: readonly Part[]): boolean => {
    const all = new Map(
      onTheWay.flatMap(switchesIn).map((s) => [`${s.name} ${s.isOn}`, s])
    );
    const isOpen =
      all.size > MAX_SETTINGS ||
      [...all.values()].some((s) => !isRight(own, s));
    return isOpen && !sawModel(own);
  };
}
