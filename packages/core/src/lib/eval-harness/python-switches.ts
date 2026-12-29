/**
 * Whether a setting may keep a Python test from the AI call: the product leaves
 * before it with `if os.getenv("AI_OFF"): return ""`, and nothing in the test
 * shows that the model was asked or that the setting is right. Pure.
 */
import type { Line } from './python-blocks';
import type { Gives, pythonClaims } from './python-claims';
import { CONDITION, type pythonFilled } from './python-filled';
import type { pythonGuards } from './python-guards';
import { cutAt } from './python-nothing';
import { oncePer, type Part, type pythonParts } from './python-parts';
import {
  type productSettings,
  type Settings,
  turned,
} from './python-product-settings';
import { namesIn, type Statement } from './python-uses';

/** The settings behind a condition, and whether each has to be on for the call. */
interface Switch {
  /** The function that asks for it. */
  of: string;
  settings: Settings;
  gives: Gives;
}

/** What comes behind a statement: whether it may lead to the call, and what the
 * function may give there. */
interface Behind {
  leads: boolean;
  returns: Line[];
}

/** Takes a setting away, or gives it nothing. */
const TURNS_OFF =
  /\b(?:delenv|pop|del|False|None)\b|["']\s*["']|["'](?:0|false|no|off)["']/i;

const RETURNS = /^\s*return\b/;
/** Does not run after the statement before it. */
const ARM = /^(?:elif|else|except)$/;
/** More in one line no person wrote. */
const MAX_PARTS = 20;

export function pythonSwitches({
  parts: names,
  filled: { bodyOf },
  guards: { isWay, leadsIn },
  claims: { sawAsked, isShown },
  settings: { settingsOf },
}: {
  parts: ReturnType<typeof pythonParts>;
  filled: ReturnType<typeof pythonFilled>;
  guards: ReturnType<typeof pythonGuards>;
  claims: ReturnType<typeof pythonClaims>;
  settings: ReturnType<typeof productSettings>;
}) {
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
  const returnsIn = oncePer(({ line, body }: Statement): Line[] =>
    RETURNS.test(line.text)
      ? [line]
      : body.flatMap((s) => returnsIn(s)).slice(0, MAX_PARTS)
  );
  /** The settings with which a function leaves before it asks the model. */
  const switchesIn = oncePer((part: Part): Switch[] => {
    const found: Switch[] = [];
    const of = part.name;
    /** Of `return ask(q) if key else "off"`. */
    const readInline = ({ at, text }: Line) => {
      const [before = '', rest = ''] = cutAt(text, /\sif\s/) ?? [];
      const [code, after = ''] = cutAt(rest, /\selse\s/) ?? [];
      if (!code) return;
      const from = at + text.length - rest.length;
      const other = { at: at + text.length - after.length, text: after };
      const own = { at, text: before };
      const doesLead = isWay(part, own);
      const settings = settingsOf(part, code, from);
      if (settings.size > 0 && doesLead !== isWay(part, other))
        found.push({
          of,
          settings: turned(settings, doesLead),
          gives: givesOf(part, doesLead ? other : own),
        });
    };
    const givenAt = oncePer((line: Line) => givesOf(part, line));
    /** Whether the call is behind these statements, not in one of them. */
    const read = (body: readonly Statement[], after: Behind): boolean => {
      const behind: { all: Behind; notArms: Behind }[] = [];
      let [next, notArms] = [after, after];
      for (let i = body.length - 1; i >= 0; i--) {
        const own = returnsIn(body[i]);
        const isEnd = RETURNS.test(body[i].line.text);
        behind[i] = { all: next, notArms };
        next = {
          leads: leadsIn(part, [body[i]]) || (!isEnd && next.leads),
          returns: isEnd ? own : [...own, ...next.returns].slice(0, MAX_PARTS),
        };
        if (!ARM.test(body[i].word)) notArms = next;
      }
      for (const [i, { word, line, body: inside }] of body.entries()) {
        const { at, text } = line;
        const code = CONDITION.exec(text)?.[1];
        const settings =
          code && settingsOf(part, code, at + text.indexOf(code));
        if (!code) readInline(line);
        if (settings && settings.size > 0) {
          const doesLead = leadsIn(part, inside);
          const { leads, returns } = behind[i].all;
          const off = doesLead ? returns : inside.flatMap(returnsIn);
          const gives = off.slice(0, MAX_PARTS).map(givenAt);
          if (doesLead && gives.length === 0) gives.push(givesOf(part));
          if (doesLead !== leads)
            for (const g of gives)
              found.push({
                of,
                settings: turned(settings, doesLead),
                gives: g,
              });
        }
        if (word && !read(inside, behind[i].notArms)) return false;
        if (isWay(part, line)) return false;
      }
      return true;
    };
    read(bodyOf(part), { leads: false, returns: [] });
    return found;
  });

  /** The lines of a function with a word, in small letters. */
  const linesWith = oncePer((part: Part) => {
    const by = new Map<string, Set<Line>>();
    for (const line of part.lines) {
      const texts = names.textsIn(part, line).map((t) => t.text);
      const all = [line.text, ...texts].join(' ').toLowerCase();
      for (const word of all.match(/\w+/g) ?? [])
        by.set(word, (by.get(word) ?? new Set()).add(line));
    }
    return by;
  });
  /** Whether a function of a test sets it so that the model is asked. */
  const isRightIn = oncePer(({ settings }: Switch) => {
    const words = [...settings].map(([name, isOn]) => {
      const said = name.replace(/\W/g, '\\$&');
      const first = /\w+/.exec(name.toLowerCase())?.[0] ?? '';
      // The lines with one word are known: only a longer name is looked for.
      const word =
        said === name ? null : new RegExp(`(?<!\\w)${said}(?!\\w)`, 'i');
      return { first, word, isOn };
    });
    return oncePer((part: Part) => {
      const near = words.flatMap((w) => [
        ...(linesWith(part).get(w.first) ?? []),
      ]);
      return near.some((line) => {
        const texts = names.textsIn(part, line);
        const named = words.filter(({ first, word }) =>
          word
            ? word.test(line.text) || texts.some((t) => word.test(t.text))
            : linesWith(part).get(first)?.has(line)
        );
        if (named.length === 0) return false;
        const all = texts.map((t) => `"${t.text}"`).join();
        const code = line.text.replace(/["']\s*["']|\braising\s*=\s*\w+/g, '');
        const isOff = TURNS_OFF.test(`${code} ${all}`);
        return named.some(({ isOn }) => isOn !== isOff);
      });
    });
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
        // What makes the client goes on without the setting: `return OpenAI(…)`
        .filter((s) => s.gives.isPlain || !chain.includes(s.of))
        .map((s) => [JSON.stringify([...s.settings, s.gives.code]), s])
    );
    const open = [...all.values()].filter((s) => !own.some(isRightIn(s)));
    return (
      open.length > 0 &&
      !sawAsked(own, chain) &&
      open.some((s) => !isShown(own, s.gives))
    );
  };
}
