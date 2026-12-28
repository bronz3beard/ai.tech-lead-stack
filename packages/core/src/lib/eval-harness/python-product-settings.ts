/**
 * The settings of a Python product behind some code, as in `if not self.key:`
 * after `self.key = os.getenv("KEY")`: the names that a test can set, and whether
 * each has to be on for the code to be true. Pure.
 */
import { CONDITION, type pythonFilled } from './python-filled';
import { SELF } from './python-follow';
import { cutAt } from './python-nothing';
import type { Part, pythonParts } from './python-parts';
import { namesIn, type Statement, type Use } from './python-uses';

export type Settings = ReadonlyMap<string, boolean>;

/** `os.getenv("AI_OFF")`, `settings.AI_OFF`, `config["AI_OFF"]` */
const SETTING =
  /\b(?:getenv\s*\(|environ\s*(?:\.\s*get\s*\(|\[)|config\s*(?:\.\s*get\s*)?[([])\s*["']|\w*(?:settings|config|cfg|conf|get_settings\(\s*\)|get_config\(\s*\))\s*\.\s*(?!get\b)(\w+)(?!\w|\s*[.(])/i;
const IN_ENVIRONMENT = /["']\s+(?:not\s+)?in\s+(?:os\s*\.\s*)?environ\b/;
/** `load(os.getenv("DIR"))` is not as true as the setting; `bool(…)` is. */
const HANDED = /(?<=\w)(?<!\bbool)\([^()]*$/;
/** `if not on:`, `if on is None:`, `if mode != "live":` */
const IS_NOT = /^\s*not\b|\bis\s+None\b|!=|\bnot\s+in\b/;
/** `len(text) > settings.MAX` does not ask whether something is on. */
const IS_SIZE = /[<>]/;
const GIVES =
  /^\s*(?:return\b|((?:self\s*\.\s*)?\w+)\s*(?::\s*)?=(?!=))([\s\S]*)$/;
const NOTHING = /^(?:None|False|""|''|\[\s*\]|\{\s*\}|)$/;
const NONE: Settings = new Map();
/** A longer way to a setting, or more of them behind a name, no person wrote. */
const MAX_DEPTH = 20;
const MAX_SETTINGS = 20;

export const turned = (settings: Settings, isTrue: boolean): Settings =>
  new Map([...settings].map(([name, isOn]) => [name, isOn === isTrue]));

function addTo(found: Map<string, Settings>, name: string, settings: Settings) {
  const all = [...(found.get(name) ?? []), ...settings].slice(0, MAX_SETTINGS);
  if (all.length > 0) found.set(name, new Map(all));
}

export function productSettings({
  parts: names,
  filled: { bodyOf },
}: {
  parts: ReturnType<typeof pythonParts>;
  filled: ReturnType<typeof pythonFilled>;
}) {
  const settingIn = (part: Part, code: string, at: number): string | null => {
    if (IN_ENVIRONMENT.test(code))
      return names.textsIn(part, { at, text: code })[0]?.text ?? null;
    const m = SETTING.exec(code);
    if (!m || HANDED.test(code.slice(0, m.index))) return null;
    const from = at + m.index + m[0].length;
    const line = { at: from - 1, text: code.slice(from - at - 1) };
    return m[1] ?? names.textsIn(part, line)[0]?.text ?? null;
  };

  const known = new Map<Part, Map<string, Settings>>();
  /** What is behind the names that a function gives something, its members
   * (`self.key`) and what it returns (`return`). */
  const givenIn = (part: Part, depth: number): Map<string, Settings> => {
    const before = known.get(part);
    if (before) return before;
    const found = new Map<string, Settings>();
    // Functions that call each other come back here.
    known.set(part, found);
    const empty = new Set<string>();
    /** `under` is behind the condition around the statements. */
    const read = (body: readonly Statement[], under: Settings) => {
      let last = NONE;
      for (const { word, line, body: inside } of body) {
        const { at, text } = line;
        const [, given = 'return', value] = GIVES.exec(text) ?? [];
        if (value !== undefined) {
          const name = given.replace(/\s/g, '');
          const isNothing = NOTHING.test(value.trim());
          const from = at + text.length - value.length;
          // `if not key: return None`; `client = None`, `if key: client = …`
          if (isNothing || empty.has(name))
            addTo(found, name, turned(under, !isNothing));
          if (isNothing) empty.add(name);
          else addTo(found, name, settingsOf(part, value, from, depth + 1));
        }
        const code = CONDITION.exec(text)?.[1];
        if (code)
          last = settingsOf(part, code, at + text.indexOf(code), depth + 1);
        else last = word === 'else' ? turned(last, false) : NONE;
        read(inside, code || word === 'else' ? last : under);
      }
    };
    read(bodyOf(part), NONE);
    return found;
  };
  const members = new Map<Part, Map<string, Settings>>();
  /** What is behind the members and methods of a class. */
  const membersOf = (part: Part, depth: number): Map<string, Settings> => {
    const before = members.get(part);
    if (before) return before;
    const found = new Map<string, Settings>();
    members.set(part, found);
    for (const p of [...names.familyOf(part)].flatMap(names.allInside))
      if (p.kind === 'def')
        for (const [name, settings] of givenIn(p, depth)) {
          const member =
            name === 'return' ? p.name : /^self\.(\w+)$/.exec(name)?.[1];
          if (member) addTo(found, member, settings);
        }
    return found;
  };
  /** What is behind a name that is not that of a setting itself. */
  const behind = (part: Part, use: Use, depth: number): Settings => {
    const { root, chain, isCalled } = use;
    if (SELF.test(root)) {
      const around = names.classAround(part);
      return (around && membersOf(around, depth).get(chain[0])) ?? NONE;
    }
    const own = givenIn(part, depth).get(root);
    if (own) return chain.length === 0 ? own : NONE;
    const { parts, chain: rest } = names.partsFor(part, use);
    const [to, ...others] = parts;
    if (!to || others.length > 0 || rest.length > 0) return NONE;
    if (to.kind === 'def')
      return (isCalled && givenIn(to, depth).get('return')) || NONE;
    const whole = to.kind === 'value' && names.wholeOf(to.file);
    return (whole && givenIn(whole, depth).get(to.name)) || NONE;
  };
  /** The settings behind some code. */
  const settingsOf = (
    part: Part,
    code: string,
    at: number,
    depth = 0
  ): Settings => {
    if (depth > MAX_DEPTH) return NONE;
    const go = (text: string, from: number) =>
      settingsOf(part, text, at + from, depth + 1);
    const asked = cutAt(code, /\sif\s/);
    const other = asked && cutAt(asked[1], /\selse\s/);
    if (other) {
      // `OpenAI() if key else None`
      const isTrue = NOTHING.test(other[1].trim());
      return isTrue || NOTHING.test(asked[0].trim())
        ? turned(go(other[0], code.length - asked[1].length), isTrue)
        : NONE;
    }
    const sides = cutAt(code, /\s(?:and|or)\s/);
    if (sides)
      return new Map([
        ...go(sides[0], 0),
        ...go(sides[1], code.length - sides[1].length),
      ]);
    if (IS_SIZE.test(code)) return NONE;
    const isTrue = !IS_NOT.test(code);
    const own = settingIn(part, code, at);
    if (own) return new Map([[own, isTrue]]);
    const found = new Map<string, boolean>();
    for (const { use } of namesIn(code).slice(0, MAX_SETTINGS)) {
      if (HANDED.test(code.slice(0, use.at))) continue;
      const settings = behind(part, use, depth);
      if (settings.size === 0) continue;
      // A test can also replace what is on the way: `get_client`.
      const isOwn = use.chain.length === 0 && known.get(part)?.has(use.root);
      if (!isOwn) found.set(use.chain.at(-1) ?? use.root, isTrue);
      for (const [name, isOn] of settings) found.set(name, isOn === isTrue);
    }
    return found;
  };
  return { settingsOf };
}
