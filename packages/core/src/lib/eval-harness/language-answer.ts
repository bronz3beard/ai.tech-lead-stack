/**
 * Whether the answer of a model is checked before the code uses it, in the
 * languages that are not parsed. Follows the answer on from the call. A check
 * counts only in a listed form, on the way that every answer takes. Pure.
 */
import {
  AND,
  NOT,
  OR,
  armsOf,
  around,
  assignmentIn,
  boundIn,
  type Call,
  callsIn,
  childrenOf,
  conditionOf,
  isArm,
  holds,
  LOGS,
  PLAIN,
  rootOf,
  raises,
  withNumbers,
  wordsIn,
} from './language-expressions';
import { canBeEmpty, type Kind, readBy } from './language-shapes';
import {
  closing,
  type Code,
  type Fn,
  split,
  type Syntax,
} from './language-statements';

/** What a name holds, with the sign that stands for it in the patterns below:
 * the text of the answer, all of its data, one field, the verdict of a
 * validator, Go's `ok` of a field, the error of a read. */
const SIGN = {
  text: '§t',
  data: '§d',
  field: '§',
  verdict: '§v',
  ok: '§k',
  error: '§e',
};
type Mark = keyof typeof SIGN;
/** Names for what a call in a statement gives. */
export const ANSWER = '_answer';
const GIVES: Record<string, Mark> = {
  _data: 'data',
  _verdict: 'verdict',
  _error: 'error',
};

/** The code has to look at the error or the verdict that these give. */
const JUDGES: Partial<Record<Syntax, RegExp>> = {
  go: /\.(?:Struct|Validate)$/,
  java: /(?:[vV]alidator|[sS]chema)\w*\.validate$/,
  php: /^\\?Validator::make$/,
};

const EMPTY = `(?:null|nil|None|["']{2})`;
const F = '§(?!\\w)';
/** Holds when a field is missing in the answer or of another type. */
const LACKS = new RegExp(
  [
    `${F}\\s*={2,3}\\s*${EMPTY}`,
    // Not the one value, or none of a written list of them.
    `${F}\\s*!==?\\s*["']\\s+["']|${F}\\s+not\\s+in\\b`,
    `${F}\\s+(?:is\\s+(?:None|null|not\\s+(?!null|None)\\w+)|is!|!is)\\s*|\\bnot\\s+in\\s+§d`,
    `${F}\\.(?:(?:nil|blank|empty)\\?|is(?:Empty|Blank|Null|MissingNode|_none|_null|_empty)\\()`,
    `(?:is_null|is_nil|empty|IsNullOr\\w+)\\(\\s*${F}`,
  ].join('|')
);
/** Holds when a validator says no, or Go's `ok`. */
const SAYS_NO = /§v\s*!=\s*nil|§v\.fails\(|^!\s*§v\.isEmpty|^!\s*§k/;
/** Holds when it is there and fits. */
const HAS = new RegExp(
  [
    `["']\\s+in\\s+§d|===\\s*${F}|\\$\\w+\\(\\s*${F}`,
    `(?:isset|isinstance|is_(?:string|int|integer|float|bool|numeric|array|binary|number|list|map))\\(\\s*${F}`,
    `(?:array_key_exists\\([^,]*,|Map\\.has_key\\?\\()\\s*§d|§d\\.(?:key\\?|has_key\\?|has|hasNonNull|[cC]ontainsKey|TryGet(?:Property|Value))\\(`,
    `${F}\\.(?:is_a\\?|is(?:Textual|Number|Array|Boolean|Int|_some|_string))\\(|${F}\\s*!==?\\s*${EMPTY}`,
    `let\\s+\\w+\\s*=\\s*${F}\\s*(?:as\\?|$)|let\\s+(?:Ok\\([^)]*\\)\\s*=|\\w+\\s*=\\s*try\\?)\\s*§d|${F}\\s+is\\s+(?![Tt]rue|[Ff]alse)\\w`,
  ].join('|')
);
/** `data["status"] ?? throw …`, `.ok_or(…)?`, `requireNotNull(…)`, `%{…} = data` */
const STOPS = new RegExp(
  `${F}[^;]*?(?:\\?\\?|\\?:)\\s*\\(?\\s*throw\\b|${F}[^;]*\\.ok_or(?:_else)?\\(.*\\?|(?:requireNotNull|checkNotNull|requireNonNull)\\(\\s*${F}|%\\{[^}]*=>[^}]*\\}+\\s*=\\s*§d|§v\\.validate\\(`
);
/** A test for no answer at all, or of the error of a read: no field is named. */
const IS_WHOLE =
  /^[\s(!]*(?:not\s+)?§[dte](?:[?!]?\.(?:nil|empty|blank|present|isEmpty|isNull)\??(?:\(\s*\))?)?[\s)]*(?:(?:[!=]=+|is)\s*(?:null|nil|None|["']{2})[\s)]*)?$/;

/** A member of the data is a field, unless it says something about the data. */
const ACCESS =
  /(?:[!?]?\.(?:get\w*|opt\w*|path|dig)\(\s*:?["'][^()]*\)|\s?\[[^[\]]+\]|[!?]?\s?\.(?!(?:valid|verif|check|ensure|assert|unwrap|expect)\w*|is[A-Z_])\w+(?:\(\))?(?![\w?(]))+/y;
const NAMES = /(?<![\w.§])[$@]{0,2}([\p{L}_]\w*)/gu;

/** Behind a read, in place of its error: `JSON.parse(text) rescue nil`, `?? Answer("")`. */
const DROPS_ERROR = /^[\s)}]*(?:rescue\s|\?\?(?!\s*throw))/;
/** An argument that is all of the answer and nothing else. */
const IS_DATA = /^(?:\w+\s*[=:]\s*)?[*&$]*§d[\w.()!]*$/;
/** They give a part of what they get, or the same in another form. */
const KEEPS = /^(?:Ok|get\w*|byte)$/;
/** They print, keep or send on what they are given, and check nothing. */
const USES =
  /^(?:e?[pP]rint\w*!?|info|debug|warn\w*|describe|\w*(?:[sS]erialize|dumps)\w*|(?:write|save|store|persist|insert|put|send|emit|publish|append|push|add|update|upsert|cache|set|render|show|display|create|post|file_put|Save|Store|Add|Write|Insert|Send)\w*!?)$/;
/** They only look at what they are given. */
const LOOKS_AT = /^(?:is_?[a-zA-Z]\w*\??|\w*key\w*\??)$/;
/** They say something of the reply and nothing of the answer. */
const LOOKS_AT_STATUS = /\.(?:raise_for_status|EnsureSuccessStatusCode)\(\)$/;
/** Words of a check. */
const CHECKS =
  /(?<!in)valid|verif|\w\(\*\*|assert|instanceof|\.is_a\?|ok_or|\bcheck|\bensure|\bfetch\b|\bas[!?]|\bas (?:String|int|num)|§.*\.(?:unwrap\(|expect)|§\s?!!|§\s?!$|§(?!\w)[^;]*\?[?:]|§\s*\{\}|\b(?:case|switch|when|match)\b|\bwith\b.*<-/i;
/** Ruby needs no brackets: `validate! data`, `Answer.new **data`,
 * `data.fetch "title"`, `data["title"] or raise`, `data => {title:}`. */
const COMMAND = /([\w!?]+) +\*{0,2}§d|§ +(?:["':]|or +raise\b)|^\s*§d +=>/;
const NO_COMMAND =
  /^(?:return|if|unless|elsif|and|or|not|in|when|case|puts|pp?)$/;
/** They change a part of what they are called on. */
const CHANGES =
  /(?<![\w.])[$@]?(\w+)(?:\.\w+|\[[^\]]*\])*?\.(?:add|also|append|apply|clear|delete|insert|merge!|pop|push|put|remove|set|update)\w*[ (]|\b(?:del|unset)\b[\s(]*\$?(\w+)/g;
/** Errors of an answer without a field, in an arm around. */
const MISSES = /KeyError|KeyNotFound|TypeError|Null(?:Pointer|Reference)/;
/** An assignment that makes a variable, where a language tells. */
const DECLARES: Partial<Record<Syntax, RegExp>> = {
  go: /:=/,
  rust: /\blet\b/,
  swift: /\b(?:let|var)\b/,
  kotlin: /\bva[lr]\b/,
  java: /[\w>\]]\s+\w+\s*=/,
  csharp: /[\w>\])?]\s+\w+\s*=/,
  dart: /[\w>?]\s+\w+\s*=/,
};
/** Names of the answer inside the reply of a web request. */
const ENVELOPE = /output|content/i;

/** Where a wrong answer shows, on the way that every answer takes. */
export interface Show {
  i: number;
  /** `raises`: it leaves with an error. `bad` and `good`: a test that holds for
   * a wrong answer, or only for a right one. */
  does: 'raises' | 'bad' | 'good';
  /** The error that is raised by hand, or ''. */
  error: string;
  /** What the test runs. */
  branch: string[];
}
export interface Followed {
  /** Where the answer is read as data, and into what. */
  read?: number;
  kind?: Kind;
  type?: string;
  /** The listed check, on the way of every answer. */
  proof?: number;
  /** Something that looks like a check. */
  maybe?: number;
  /** Its text goes to a function that nobody reads here. */
  passed?: number;
  /** All of the data is given back unchecked. */
  leaves: boolean;
  shows: Show[];
}

/** `retry(3) {`, `@retry(…)`, `retry.Do(func() …)`. */
export const LIBRARY =
  /@(?:\w+\.)*(?:retry|on_exception|Retryable)\b|(?<![\w.])(?:retry(?:\.Do)?|Retriable\.retriable|(?:Async)?Retrying|Retry::spawn)(?=\s*\()/;
/** A block or a function in the arguments of a call. */
const IN_BLOCK = /\{\}|\blambda\b|\)\s*=>|->/;
const OWN_BLOCK = /^(?:if|else|for|while)\b|\.times\b/;
const RUNS_IT = /\bwithContext\b/;
/** The statement hands a block or a function to another function, which may
 * drop an error in it or run it again. */
export const handsOn = (code: Code, i: number): boolean => {
  const { text } = code.statements[i];
  return (
    !LIBRARY.test(text) &&
    !RUNS_IT.test(text) &&
    (/=\s*[\w.]+(?:\(.*\))?\s*\{\}/.test(text) ||
      callsIn(text).some((c) => IN_BLOCK.test(c.args)))
  );
};
/** The blocks of a statement run where they stand: an error in them goes on. */
export const runsInPlace = (code: Code, i: number): boolean => {
  const { text } = code.statements[i];
  if (code.heads.has(i)) return !handsOn(code, i);
  return (
    [LIBRARY, RUNS_IT, OWN_BLOCK].some((r) => r.test(text)) ||
    (PLAIN.test(text) && !SWALLOWS.test(text))
  );
};
/** `check = lambda: `: what follows may never run. */
export const isKept = (text: string): boolean =>
  /\b(?:lambda|proc)\b|[\w)]\s*=>|->|=\s*(?:move\s*)?\|/.test(text);
/** `with suppress(ValueError):` */
const SWALLOWS =
  /^with\b.*(?:suppress|ignor|swallow|silen|safe|catch|handl|guard)/i;
/** The libraries of these validators, in the head of a file. */
const VALIDATORS =
  /^[ \t]*(?:import\b.*|"[^"\n]*)(?:\w\.validation\b|playground\/validator|jsonschema)/m;
/** Reading something else than JSON stops here with an error; the others of
 * these languages give the error as a value. */
const RAISES_READ: Partial<Record<Syntax, RegExp>> = {
  php: /JSON_THROW_ON_ERROR/,
  elixir: /decode!/,
  go: /^return\b/,
};
/** `source` is the statement of a read, `rest` what stands behind the read. */
function canRaise(source: string, rest: string, syntax: Syntax): boolean {
  if (syntax !== 'rust') return RAISES_READ[syntax]?.test(source) ?? true;
  // The same error with more to say; any other call may replace it.
  const more = /^\s*\.(?:map_err|context|with_context)/.exec(rest)?.[0];
  return more
    ? canRaise(source, rest.slice(closing(rest, more.length) + 1), syntax)
    : /^\s*(?:\?|\.unwrap\(|\.expect\()/.test(rest);
}

/** Whether a test holds for a wrong answer, or only for a right one. */
function sideOf(test: string): 'bad' | 'good' | null {
  if (/(?:!|\bnot)\s*\(/.test(test)) return null;
  const says = test
    .split(OR)
    .map((p) => p.trim())
    .map((part) => {
      if (SAYS_NO.test(part)) return 'bad';
      // `!data["error"].is_null()` holds when the field is there.
      if (LACKS.test(part)) return NOT.test(part) ? 'good' : 'bad';
      if (HAS.test(part)) return NOT.test(part) ? 'bad' : 'good';
      return /§e\s*!=\s*nil/.test(part) ? 'bad' : null;
    });
  // Swift: `if data["status"] == nil, isStrict`
  const isAnd = AND.test(test) || split(test).length > 1;
  if (!isAnd && says.includes('bad')) return 'bad';
  return !OR.test(test) && says.includes('good') ? 'good' : null;
}

/** Follows the answer from the call to the end of the function. */
export function follow(q: {
  code: Code;
  fn: Fn | undefined;
  /** The statement of the call, and its text with `ANSWER` for the call. */
  at: number;
  own: string;
  /** What the call gives. A web request gives the reply around it first. */
  gives: 'text' | 'reply' | 'data';
}): Followed {
  const { code, fn, at } = q;
  const { statements, syntax } = code;
  const start = fn?.index ?? -1;
  const end = fn ? statements[start].last : statements.length - 1;
  const outer = around(statements, at).filter((o) => o > start);
  const marks = new Map<string, Mark>(Object.entries(GIVES));
  marks.set(ANSWER, q.gives === 'data' ? 'data' : 'text');
  const out: Followed = { leaves: false, shows: [] };
  const isInPlace = [...outer, ...(fn ? [start] : [])].every((p) =>
    runsInPlace(code, p)
  );
  let isReply = q.gives === 'reply';
  /** From here on not every answer comes by, or it was used before. */
  let isStopped = false;

  /** Every answer comes by this statement. */
  const isOnWay = (i: number): boolean => {
    if (i > at && isArm(code, i)) return false;
    const { parent } = statements[i];
    if (parent >= at)
      return (
        ((PLAIN.test(statements[parent].text) &&
          !SWALLOWS.test(statements[parent].text)) ||
          loopsOverWritten(code, parent, start)) &&
        isOnWay(parent)
      );
    return outer.every(
      (o) =>
        holds(statements, o, i) ||
        /^(?:if|else)\b/.test(statements[o].text) ||
        PLAIN.test(statements[o].text)
    );
  };
  const marked = (text: string) => {
    let done = '';
    let from = 0;
    for (const m of text.matchAll(NAMES)) {
      const mark = marks.get(m[1]);
      if (!mark) continue;
      let to = m.index + m[0].length;
      if (text.startsWith('.RootElement', to)) to += 12;
      ACCESS.lastIndex = to;
      const access = (/data|field/.test(mark) && ACCESS.exec(text)?.[0]) || '';
      done += text.slice(from, m.index) + SIGN[access ? 'field' : mark];
      from = to + access.length;
    }
    return (done + text.slice(from)).replace(/(§\w?)\s+\./g, '$1.');
  };

  /** From here on a name holds something else: what was proven is gone. */
  const lose = (name: string) => {
    if (marks.get(name) === 'data') delete out.proof;
  };
  /** The statement sets the data again, on any of its lines, or a part of it. */
  const loseIn = (text: string) => {
    const set = [
      ...(assignmentIn(text)?.names ?? []),
      ...boundIn(text, syntax),
    ];
    for (const name of set) lose(rootOf(name));
    for (const m of text.matchAll(CHANGES)) lose(m[1] ?? m[2]);
  };
  /** All of the data goes to a function that may keep it. */
  const handsOver = (text: string) =>
    callsIn(text).some(
      (x) => !LOOKS_AT.test(x.name) && /§d/.test(marked(x.args))
    );

  /** Puts names for what the readers and validators in a text give, and keeps
   * in mind what the text sets. */
  const read = (source: string, i: number) => {
    let text = source;
    let isProven = false;
    let kind: Kind | undefined;
    /** A text that cannot be read stops here with an error. */
    let canFail = false;
    // More of them in one statement are left as they are.
    for (let n = 0; n < 6; n++) {
      let by = '_data';
      const call = callsIn(text).find((c) => {
        const args = marked(c.args);
        if (!/§[dt]/.test(marked(c.path) + args)) return false;
        // `{"status": "open", **data}`, `DEFAULTS | data`
        const isMixed =
          /§d/.test(args) && !split(args).some((a) => IS_DATA.test(a.trim()));
        if (JUDGES[syntax]?.test(c.path)) {
          // A type without a rule: nothing is checked.
          by =
            isMixed ||
            out.kind === 'lax' ||
            canBeEmpty(code, i) ||
            (syntax !== 'php' &&
              !VALIDATORS.test(code.lexed.uncommented.slice(0, 5_000)))
              ? '_nothing'
              : '_verdict';
          return true;
        }
        const found = readBy({ code, fn, call: c, i, text });
        if (!found) return false;
        if (isReply && !ENVELOPE.test(c.args)) by = ANSWER;
        else ({ kind, type: out.type } = found);
        // `… ?? Answer("")`, `try? …`
        const isReplaced =
          isMixed ||
          isKept(text.slice(0, c.from)) ||
          DROPS_ERROR.test(text.slice(c.close + 1, c.close + 40)) ||
          /\btry\?\s*$/.test(text.slice(0, c.from));
        canFail =
          !isReplaced && canRaise(source, text.slice(c.close + 1), syntax);
        return true;
      });
      if (!call) break;
      if (by === ANSWER) isReply = false;
      else if (by === '_data') isProven = kind === 'strict' && canFail;
      else out.maybe ??= i;
      const filled =
        syntax === 'go' &&
        !JUDGES.go!.test(call.path) &&
        /&([\w.]+)/.exec(call.args)?.[1];
      if (filled) {
        lose(filled);
        marks.set(filled, by === ANSWER ? 'text' : 'data');
        by = '_error';
      }
      text = text.slice(0, call.from) + by + text.slice(call.close + 1);
    }
    if (kind) {
      out.kind = kind;
      out.read ??= i;
      // It asks for its fields, and yet nothing is seen to stop.
      if (kind === 'unseen' || kind === 'strict') out.maybe ??= i;
    }
    const set = assignmentIn(text);
    const right = marked(set?.right ?? text);
    const mark = (['verdict', 'error', 'data', 'text', 'field'] as const).find(
      (m) => right.includes(SIGN[m])
    );
    const sign = marked(text);
    const isHanded = handsOver(text);
    const names = [...(set?.names ?? []), ...boundIn(text, syntax)];
    // `{"status": "", **data}`: from here on it is not the answer alone.
    isStopped ||=
      !!set &&
      mark === 'data' &&
      !/^(?:[\s(&*]|try\b|new\b)*§d[\s)!?;]*(?:as[?!]?\s[^=]*)?$/.test(right);
    for (const [n, name] of names.entries()) {
      // Go: `status, ok := data["status"].(string)`, `res, err := …`
      const isSecond = n > 0 && syntax === 'go';
      lose(name);
      if (mark === 'field' && isSecond) marks.set(name, 'ok');
      else if (mark && !isSecond) marks.set(name, mark);
      else if (isOnWay(i)) marks.delete(name);
    }
    const calls = callsIn(text);
    return { text: sign, calls, isHanded, kind, isProven, canFail };
  };

  const show = (i: number, does: Show['does'], more: Partial<Show> = {}) =>
    out.shows.push({ i, does, error: '', branch: [], ...more });
  /** The arm lets no wrong answer pass. */
  const isHeard = (a: number) =>
    bodyOf(code, a).some((s) => raises(s, code)) || asksAgain(code, a);
  /** `match from_str(…) { Ok(a) => break a, Err(_) => {} }` */
  const isMatched = (i: number) => {
    const arms = childrenOf(statements, i);
    const bad = arms.filter((n) => /^(?:Err\(|_\s)/.test(statements[n].text));
    const good = arms.filter((n) => /^Ok\(/.test(statements[n].text));
    if (bad.some((n) => !bodyOf(code, n).some((s) => LEAVES.test(s))))
      show(i, 'good', { branch: good.flatMap((n) => bodyOf(code, n)) });
    return bad.every(isHeard);
  };

  for (let i = at; i <= end; i++) {
    const s = statements[i];
    if (code.heads.has(i)) {
      i = s.last;
      continue;
    }
    if (out.proof !== undefined) loseIn(s.text);
    const isWay: boolean = !isStopped && isOnWay(i);
    const own = i === at ? q.own : s.text;
    const words = i > at && new Set(wordsIn(s.text));
    if (words && ![...marks.keys()].some((n) => words.has(n))) continue;
    const c = conditionOf(code, i);
    const tests = c ? split(c.test) : [own];
    const parts = [c?.first ?? '', ...tests].map((part) => read(part, i));
    const text = parts.map((p) => p.text).join(' ');
    const test = parts
      .slice(1)
      .map((p) => p.text)
      .join(', ');
    const kind = parts.find((p) => p.kind)?.kind;
    const stop = STOPS.exec(text);
    let isProven =
      parts.some((p) => p.isProven) ||
      // `for (name in NAMES) requireNotNull(data[name])`: maybe never.
      (!!stop && !/^for/.test(own) && !isKept(text.slice(0, stop.index)));
    if (ENVELOPE.test(own)) isReply = false;
    // An error may name the answer.
    const inner = marked(
      (c?.branch ?? []).filter((b) => !raises(b, code)).join('\n')
    );
    const isUsed = /§(?!e)/.test(inner) || parts.some((p) => p.isHanded);
    if (parts.some((p) => p.canFail)) show(i, 'raises');
    // Go: `return a, err` in a test of a field gives back an old error.
    const isOld = (b: string) => /\berr$/.test(b) && !/§[ev]/.test(test);
    const error = c?.branch.find((b) => raises(b, code) && !isOld(b));
    const side = c && isWay && sideOf(test);
    if (side) {
      const isBad = (side === 'bad') === c.isIf;
      const isAnswer = /§(?!e)/.test(test);
      const goesRound =
        c.branch.some((b) => /^(?:continue|next)\b/.test(b)) &&
        outer.some((p) => isCounted(code, p));
      isProven = isBad && isAnswer && !isUsed && (!!error || goesRound);
      show(i, isBad ? 'bad' : 'good', { branch: c.branch });
    }
    if (/^(?:let\s.*=\s*)?match\b/.test(own))
      isProven = isMatched(i) && kind === 'strict';
    const arms = armsOf(code, i, start);
    if (isProven && isWay) {
      show(i, 'raises', { error: error ?? '' });
      if (isInPlace && arms.every(isHeard)) out.proof ??= i;
    }
    const calls = parts.flatMap((p) => p.calls);
    const uses = calls.filter(
      (x) => !KEEPS.test(x.name) && /§(?:d|(?!\w))/.test(marked(x.args))
    );
    const command = syntax === 'ruby' ? COMMAND.exec(text) : null;
    const [, asks = ''] = command ?? [];
    const looksAt = (x: string) => [CHECKS, LACKS, HAS].some((r) => r.test(x));
    const looksChecked =
      c && !IS_WHOLE.test(test)
        ? /§(?![te])/.test(test) || looksAt(inner)
        : looksAt(text);
    if (
      isProven ||
      looksChecked ||
      (command && !NO_COMMAND.test(asks) && !USES.test(asks)) ||
      uses.some((x) => !USES.test(x.name)) ||
      arms.some((a) => MISSES.test(statements[a].text))
    )
      out.maybe ??= i;
    const isPassed = (x: Call) =>
      !KEEPS.test(x.name) && !USES.test(x.name) && /§t/.test(marked(x.args));
    if (calls.some(isPassed)) out.passed ??= i;
    const isGiven = calls.some(
      (x) => x.name !== 'Ok' && /§d/.test(marked(x.args))
    );
    out.leaves ||=
      /§d/.test(text) && !isGiven && (/^return\b/.test(own) || i === end);
    const set = assignmentIn(own);
    // `self.last = data`, `CACHE[q] = data`; `last = data` may be a field.
    const keeps =
      set?.adds || (/§d/.test(text) && DECLARES[syntax]?.test(own) === false);
    const isNeutral = c
      ? !isUsed
      : LOGS.test(own) ||
        LOOKS_AT_STATUS.test(own) ||
        raises(own, code) ||
        (!!set && !keeps);
    isStopped ||= !isNeutral;
  }
  return out;
}

/** The direct statements of an arm, and what stands behind its head. */
export function bodyOf(code: Code, arm: number): string[] {
  const { statements } = code;
  const tail = /=>\s*(\S[\s\S]*)$/.exec(statements[arm].text);
  return [
    ...(tail ? [tail[1]] : []),
    ...childrenOf(statements, arm).map((n) => statements[n].text),
  ].map((s) => s.replace(/^[^\n(]*?->\s*/, ''));
}
export const LEAVES = /^(?:return|break|raise|throw)\b/;
/** The arm goes round again: `retry`, or a loop that counts its tries. */
function asksAgain(code: Code, arm: number): boolean {
  const body = bodyOf(code, arm);
  return (
    !body.some((s) => LEAVES.test(s)) &&
    around(code.statements, arm).some((p) => isCounted(code, p))
  );
}

/** More than one round, and few. */
const ROUNDS = /(?<!\w|\d\.)(?:[2-9]|10)(?!\w|\.\d|\s*\*)/;
const COMPARES = /(\w+)[\s)+=1]*(?:[<>]=?|={2,3})([^)&|]*)/;
const ONE_ROUND =
  /\brange\s*\(\s*1\s*,\s*2\b|=\s*1\s*;[^;=]*<\s*2\b|\b1\s*\.\.<\s*2\b/;
/** A loop that runs a few times, or until its counter says stop. */
export function isCounted(code: Code, i: number): boolean {
  const { statements, syntax } = code;
  const { text, last } = statements[i];
  const all = statements.slice(i, last + 1);
  if (
    /^(?:let\s+\w+\s*=\s*)?(?:loop\b|for\s*(?:\{\}|\([^;]*;\s*;)|while\s*\(?\s*(?:true|True)\b)/.test(
      text
    )
  )
    return all.some((s) => {
      const [, counter, end = ''] = COMPARES.exec(s.text) ?? [];
      const grows = new RegExp(
        `(?<!\\w)${counter}\\s*(?:\\+\\+|\\+=)|\\+\\+${counter}\\b`
      );
      return (
        ROUNDS.test(withNumbers(end, code)) &&
        all.some((x) => grows.test(x.text))
      );
    });
  const head = withNumbers(text.slice(0, 200), code);
  return (
    /^(?:for|while|repeat)\b|\.times\b/.test(text) &&
    !/\b(?:len|length|size|count)\b/i.test(head) &&
    ROUNDS.test(head) &&
    !ONE_ROUND.test(head) &&
    !(syntax === 'rust' && /\b1\.\.2\b/.test(head))
  );
}

/** `for key in ("a", "b"):`, `foreach ($fields as $f => $test)`: once for each
 * field that the function writes out. */
function loopsOverWritten(
  { statements }: Code,
  i: number,
  start: number
): boolean {
  const { text } = statements[i];
  const over =
    /^for\s+\w+\s+in\s+([\w({[][^:{]*?)\s*:/.exec(text)?.[1] ??
    /^foreach\s*\(\s*\$?(\w+)\s+as\b/.exec(text)?.[1] ??
    '';
  const list = /^\w+$/.test(over)
    ? statements
        .slice(start + 1, i)
        .map((s) => assignmentIn(s.text))
        .filter((set) => set?.names.includes(over))
        .at(-1)?.right
    : over;
  return /^\s*[[({](?![\s\S]*[\p{L}_])/u.test(list ?? '');
}
