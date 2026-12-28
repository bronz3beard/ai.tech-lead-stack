/**
 * What a Python test says about the model and about its answer: whether the model
 * was asked, and what the answer has to be. Pure.
 */
import type { Line } from './python-blocks';
import { SETS } from './python-filled';
import type { pythonGuards } from './python-guards';
import { SELF } from './python-follow';
import { addTo, oncePer, type Part, type pythonParts } from './python-parts';
import { type Found, namesIn, nextSign, withoutTypes } from './python-uses';

/** What a function gives when it does not ask the model. */
export interface Gives {
  /** `""` of `return ""`; the texts in it are `x`. */
  code: string;
  /** What it may say. */
  texts: readonly string[];
  /** Whether it holds nothing but what stands there. */
  isPlain: boolean;
}
/** What a test wants of an answer: a text in it, a number, or that it is there. */
interface Claim {
  text?: string;
  value?: string;
}

/** What a stand-in is asked: `create.assert_called_once()`. */
const ASKED =
  /^(?:assert_(?:(?:not_|any_)?(?:called|await)\w*|any_call|has_calls|has_awaits)|called|awaited|(?:call|await)_(?:count|args)\w*|mock_calls)$/;
const NOT_ASKED =
  /^\s*assert\s+not\b|\bassertFalse\s*\(|(?:==|,|\bis)\s*(?:0|False|\[\s*\])(?![\w.])/;
const ASSERTS = /^\s*(?:assert\b|self\s*\.\s*assert)/;
/** `7`, `True` and other values that are something: `== 7`, `(a, 7)` */
const WANTED =
  /(?:==|(?<![.\w])is(?=\s)|,)\s*(-?(?=[\d.]*[1-9])\d+(?:\.\d+)?|True)(?![\w.])/g;
const NOTHING = /^(?:None|False|0(?:\.0*)?|""|''|\[\s*\]|\{\s*\}|\(\s*\)|)$/;
/** `client.create.return_value = answer`, `Mock(text=answer)` */
const STANDS_IN = /\b(?:return_value|side_effect|\w*Mock|SimpleNamespace)\b/;
/** A name that stands for a value of the test: `answer`. */
const VALUE =
  /(?<![.\w])(?!(?:None|and|as|assert|await|else|for|if|in|is|lambda|not|or|with)\b)[A-Za-z_]\w*(?!\w|\s*[.(=])/g;
const STATUS = /\bstatus(?:_code)?\b/;

/** More words in one line no person wrote. */
const MAX_WORDS = 200;

const wordsOf = (name: string) => name.toLowerCase().split('_').filter(Boolean);

export function pythonClaims({
  parts: names,
  guards: { doesLead, isWay },
}: {
  parts: ReturnType<typeof pythonParts>;
  guards: Pick<ReturnType<typeof pythonGuards>, 'doesLead' | 'isWay'>;
}) {
  /** The places in some lines that look at what a stand-in was asked. */
  const looksIn = oncePer((part: Part) =>
    part.lines.flatMap((line) => {
      if (!/call|await/.test(line.text)) return [];
      return namesIn(line.text).flatMap(({ use }) => {
        const at = use.chain.findIndex((name) => ASKED.test(name));
        const all = [use.root, ...use.chain.slice(0, at)];
        const of = all.filter((name) => name && !SELF.test(name));
        if (at < 0 || of.length === 0) return [];
        const isNot = /_not_/.test(use.chain[at]) || NOT_ASKED.test(line.text);
        return [{ of, isNot }];
      });
    })
  );
  /** The words next to each word of a function: `client` of `asked` in
   * `with patch("app.ask.client") as asked:`. A parameter may be from what stands
   * above the function. */
  const saidIn = oncePer((part: Part) => {
    const by = new Map<string, string[][]>();
    const above: string[] = [];
    for (const line of part.lines) {
      const texts = names.textsIn(part, line).map((t) => t.text);
      const words = [line.text, ...texts].join(' ').match(/\w+/g) ?? [];
      if (words.length > MAX_WORDS) continue;
      if (/^\s*@/.test(line.text)) above.push(...words);
      const { parameters } = withoutTypes(line.text);
      for (const name of new Set(words)) addTo(by, name, words);
      for (const name of parameters) addTo(by, name, above);
    }
    return by;
  });
  /** What the stand-ins of a test were asked: by the method, `.create`, or by a
   * word next to a name that stands alone. */
  const asksIn = oncePer((own: readonly Part[]) => {
    const by = new Map<string, boolean>();
    const add = (name: string, isAsked: boolean) =>
      by.set(name, isAsked || (by.get(name) ?? false));
    for (const part of own) {
      const alone = new Set<string>();
      for (const { of, isNot } of looksIn(part)) {
        if (of.length > 1) add(`.${of.at(-1)}`, !isNot);
        else alone.add(`${isNot ? '!' : ''}${of[0]}`);
      }
      for (const look of alone) {
        const name = look.replace('!', '');
        for (const words of [[name], ...(saidIn(part).get(name) ?? [])])
          for (const word of words.flatMap(wordsOf)) add(word, look === name);
      }
    }
    return by;
  });
  /** Whether a test saw that the model was asked, or that it was not; null when
   * it does not look. `chain` is how the product asks it: `client`, `create`. */
  const sawAsked = (
    own: readonly Part[],
    chain: readonly string[]
  ): boolean | null => {
    const asks = asksIn(own);
    const seen = [`.${chain.at(-1)}`, ...chain.flatMap(wordsOf)].flatMap(
      (name) => asks.get(name) ?? []
    );
    return seen.includes(true) || (seen.length > 0 ? false : null);
  };

  /** The calls in a line that lead to the model. */
  const waysIn = (part: Part, line: Line): Found[] =>
    isWay(part, line)
      ? namesIn(line.text).filter(
          (f) => f.use.isCalled && doesLead(part, f.use)
        )
      : [];
  /** What a function of a test wants of the answer, and the texts that it gives
   * the product. */
  const claimsIn = oncePer((part: Part) => {
    const claims: Claim[] = [];
    const inputs: string[] = [];
    const answers = new Set<string>();
    const isOfAnswer = ({ use }: Found) => answers.has(use.root);
    const hasWay = part.lines.some((l) => isWay(part, l));
    /** The names of values in a stand-in. */
    const given = new Set<string>();
    for (const line of part.lines) {
      const { text } = line;
      const ways = waysIn(part, line);
      const isIn = (at: number) =>
        ways.some((f) => at > line.at + f.use.at && at < line.at + f.end);
      const texts = names.textsIn(part, line);
      const values = text.match(VALUE) ?? [];
      if (STANDS_IN.test(text)) for (const v of values) given.add(v);
      const isAnswer = ways.length > 0 || namesIn(text).some(isOfAnswer);
      if (!ASSERTS.test(text)) {
        const [, name] = SETS.exec(text) ?? [];
        if (name && isAnswer) answers.add(name);
        else if (!STANDS_IN.test(text))
          inputs.push(...texts.map((t) => t.text));
        if (isAnswer)
          for (const t of texts) if (isIn(t.at)) inputs.push(t.text);
        continue;
      }
      for (const t of texts) if (isIn(t.at)) inputs.push(t.text);
      if ((hasWay && !isAnswer) || STATUS.test(text)) continue;
      const end = /^\s*assert\b/.test(text)
        ? nextSign(text, 0, ',')
        : text.length;
      for (const t of texts)
        if (!isIn(t.at) && t.at < line.at + end && t.text.trim())
          claims.push({ text: t.text.trim() });
      let rest = '';
      for (const f of ways)
        if (f.use.at >= rest.length)
          rest += `${text.slice(rest.length, f.use.at)}${'a'.repeat(f.end - f.use.at)}`;
      rest = (rest + text.slice(rest.length)).slice(0, end);
      for (const [, value] of rest.matchAll(WANTED)) claims.push({ value });
      if (values.some((v) => given.has(v))) claims.push({ value: 'given' });
      const isThere = /^\s*assert\s+(?:await\s+)?([\w.]+)\s*$/.exec(rest)?.[1];
      if (isThere) claims.push({});
    }
    return { claims, inputs: inputs.join('\n') };
  });
  /** Whether a test wants something of the answer that the product does not give
   * without the model. */
  const isShown = (own: readonly Part[], { code, texts, isPlain }: Gives) => {
    const isSaid = (text: string) =>
      texts.some((t) => t.includes(text)) ||
      (!isPlain && own.some((p) => claimsIn(p).inputs.includes(text)));
    return own.some((part) =>
      claimsIn(part).claims.some(({ text, value }) =>
        text
          ? !isSaid(text)
          : value
            ? value === 'given' || (isPlain && value !== code)
            : isPlain && NOTHING.test(code)
      )
    );
  };
  return { sawAsked, isShown };
}
