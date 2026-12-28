/**
 * Whether a setting may keep a Python test from the AI call: the product leaves
 * before it with `if os.getenv("AI_OFF"): return ""`, and nothing in the test
 * shows that the model was asked or that the setting is right. Pure.
 */
import type { Line } from './python-blocks';
import type { Gives, pythonClaims } from './python-claims';
import { type pythonFilled, SETS } from './python-filled';
import type { pythonGuards } from './python-guards';
import { oncePer, type Part, type pythonParts } from './python-parts';
import { namesIn, type Statement } from './python-uses';

/** A setting, and whether it has to be there for the call. */
interface Switch {
  name: string;
  isOn: boolean;
  gives: Gives;
}

/** `os.getenv("AI_OFF")`, `settings.AI_OFF`, `config["AI_OFF"]` */
const SETTING =
  /\b(?:getenv\s*\(|environ\s*(?:\.\s*get\s*\(|\[)|config\s*(?:\.\s*get\s*)?[([])\s*["']|\b(?:settings|config|cfg|conf|get_settings\(\s*\)|get_config\(\s*\))\s*\.\s*(?!get\b)(\w+)(?!\s*[.(\w])/i;
const CONDITION = /^\s*(?:el)?if\b([\s\S]*):\s*$/;
/** `if not on:`, `if on is None:`, `if mode != "live":` */
const IS_NOT = /^\s*not\b|\bis\s+None\b|!=/;
/** Takes a setting away, or gives it nothing. */
const TURNS_OFF =
  /\b(?:delenv|pop|del|False|None)\b|["']\s*["']|["'](?:0|false|no|off)["']/i;

const RETURNS = /^\s*return\b/;
/** More in one line no person wrote. */
const MAX_PARTS = 20;

export function pythonSwitches({
  parts: names,
  filled: { bodyOf },
  guards: { isWay, leadsIn },
  claims: { sawAsked, isShown },
}: {
  parts: ReturnType<typeof pythonParts>;
  filled: ReturnType<typeof pythonFilled>;
  guards: ReturnType<typeof pythonGuards>;
  claims: ReturnType<typeof pythonClaims>;
}) {
  /** The setting that some code reads. */
  const settingIn = (part: Part, code: string, at: number): string | null => {
    const m = SETTING.exec(code);
    if (!m) return null;
    const from = at + m.index + m[0].length;
    const line = { at: from - 1, text: code.slice(from - at - 1) };
    return m[1] ?? names.textsIn(part, line)[0]?.text ?? null;
  };
  /** What a function gives with such a line; nothing without one. */
  const givesOf = (part: Part, line?: Line): Gives => {
    const code = line?.text.replace(RETURNS, '').trim() ?? 'None';
    const used = line ? namesIn(line.text) : [];
    const from = used
      .flatMap(({ use }) => names.partsFor(part, use).parts)
      .slice(0, MAX_PARTS)
      .flatMap((p) => p.lines.flatMap((l) => names.textsIn(p, l)));
    const own = line ? names.textsIn(part, line) : [];
    return {
      code,
      texts: [...own, ...from].map((t) => t.text),
      isPlain: !/[A-Za-z_]/.test(
        code.replace(/\b(?:None|True|False|x+)\b/g, '')
      ),
    };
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
          const off = (doesLead ? body.slice(i + 1) : inside).find((s) =>
            RETURNS.test(s.line.text)
          );
          if (doesLead !== last > i && (doesLead || off))
            found.push({
              name: setting,
              isOn: doesLead !== isNot,
              gives: givesOf(part, off?.line),
            });
        }
        if (word && !read(inside)) return false;
        if (isWay(part, line)) return false;
      }
      return true;
    };
    read(bodyOf(part));
    return found;
  });

  /** Whether a function of a test sets it so that the model is asked. */
  const isRightIn = oncePer(({ name, isOn }: Switch) => {
    const said = name.replace(/\W/g, '\\$&');
    const word = new RegExp(`(?<!\\w)${said}(?!\\w)`, 'i');
    return oncePer((part: Part) =>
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
  });
  /** For what runs with a test: its own code, and the product on the way. */
  return ({
    own,
    onTheWay,
    chain,
  }: {
    own: readonly Part[];
    onTheWay: readonly Part[];
    /** How the product asks the model: `client`, `responses`, `create`. */
    chain: readonly string[];
  }): boolean => {
    const all = new Map(
      onTheWay
        .flatMap(switchesIn)
        .map((s) => [JSON.stringify([s.name, s.isOn, s.gives.code]), s])
    );
    const open = [...all.values()].filter((s) => !own.some(isRightIn(s)));
    return (
      open.length > 0 &&
      !sawAsked(own, chain) &&
      open.some((s) => !isShown(own, s.gives))
    );
  };
}
