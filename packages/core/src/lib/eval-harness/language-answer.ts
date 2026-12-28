/**
 * Whether the answer of a model is checked before the code uses it, in the
 * languages that are not parsed. Follows the answer on from the call. A check
 * counts only in a listed form, on the way that every answer takes. Pure.
 */
import {
  AFTER_TRY,
  AND,
  NOT,
  OR,
  ARM,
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
  numberIn,
  numbersIn,
  PLAIN,
  raisedIn,
  rootOf,
  raises,
  TURNS,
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
 * the text of the answer, all of its data, one field, a field that may be
 * something else when it is missing, the verdict of a validator, Go's `ok` of
 * a field, the error of a read. */
const SIGN = {
  text: '§t',
  data: '§d',
  field: '§',
  other: '§o',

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

const EMPTY = '(?:null|nil|None)';
const F = '§(?!\\w)';
/** Not `in ("open", None)`. */
const NO_NONE = '(?!.*\\bNone\\b)';
/** Holds when a field is missing in the answer or of another type. */
const LACKS = new RegExp(
  [
    `${F}\\s*={2,3}\\s*${EMPTY}`,
    // Not the one value, or none of a written list of them.
    `${F}\\s*!==?\\s*["']\\s+["']|${F}\\s+not\\s+in\\b${NO_NONE}`,
    `${F}\\s+(?:is\\s+(?:None|null|not\\s+(?!null|None)\\w+)|is!|!is)\\s*|\\bnot\\s+in\\s+§d`,
    `${F}\\.(?:(?:nil|blank|empty)\\?|is(?:Empty|Blank|Null|MissingNode|_none|_null|_empty)\\()`,
    `(?:is_null|is_nil|empty|IsNullOr\\w+)\\(\\s*${F}`,
    // Jackson: `data.path("status")` is a node without a value.
    '§o\\.isMissingNode\\(',
  ].join('|')
);
/** Holds when a validator says no, or Go's `ok`. */
const SAYS_NO = /§v\s*!=\s*nil|§v\.fails\(|^!\s*§v\.isEmpty|^!\s*§k/;
/** Holds when it is there and fits. */
const HAS = new RegExp(
  [
    `["']\\s+in\\s+§d|===\\s*${F}|\\$\\w+\\(\\s*${F}`,
    `(?:isset|isinstance|is_(?:string|int|integer|float|bool|numeric|array|binary|number|list|map))\\(\\s*${F}${NO_NONE}`,
    `(?:array_key_exists\\([^,]*,|Map\\.has_key\\?\\()\\s*§d|§d\\.(?:key\\?|has_key\\?|has|hasNonNull|[cC]ontainsKey|TryGet(?:Property|Value))\\(`,
    `${F}\\.(?:is_a\\?|is(?:_some|_string))\\(|§o?\\.is(?:Textual|Number|Array|Boolean|Int)\\(|${F}\\s*!==?\\s*${EMPTY}`,
    `let\\s+\\w+\\s*=\\s*${F}\\s*(?:as\\?|$)|let\\s+(?:Ok\\([^)]*\\)\\s*=|\\w+\\s*=\\s*try\\?)\\s*§d|${F}\\s+is\\s+(?![Tt]rue|[Ff]alse)\\w`,
  ].join('|')
);
/** `data["status"] ?? throw …`, `.ok_or(…)?`, `.context(…)?`,
 * `requireNotNull(…)`, `%{…} = data` */
const STOPS = new RegExp(
  `${F}[^;]*?(?:\\?\\?|\\?:)\\s*\\(?\\s*throw\\b|${F}[^;]*\\.(?:ok_or(?:_else)?|(?:with_)?context)\\(.*\\?|(?:requireNotNull|checkNotNull|requireNonNull)\\(\\s*${F}|%\\{[^}]*=>[^}]*\\}+\\s*=\\s*§d|§v\\.validate\\(`
);
/** A test for no answer at all, or of the error of a read: no field is named. */
const IS_WHOLE =
  /^[\s(!]*(?:not\s+)?§[dte](?:[?!]?\.(?:nil|empty|blank|present|isEmpty|isNull)\??(?:\(\s*\))?)?[\s)]*(?:(?:[!=]=+|is)\s*(?:null|nil|None|["']{2})[\s)]*)?$/;

/** A member of the data is a field, unless it says something about the data. */
const ACCESS =
  /(?:[!?]?\.(?:get\w*|opt\w*|path|dig)\(\s*:?["'][^()]*\)|\s?\[[^[\]]+\]|[!?]?\s?\.(?!(?:valid|verif|check|ensure|assert|unwrap|expect)\w*|is[A-Z_])\w+(?:\(\))?(?![\w?(]))+/y;
const NAMES = /(?<![\w.§])[$@]{0,2}([\p{L}_]\w*)/gu;
/** A field that is read with a value for a missing one: `get("n", 0)`,
 * `optInt("n")`, `path("n")`, Ruby's `["n"].to_f`. */
const HAS_DEFAULT =
  /\.(?:(?:opt|path|get\w*(?:Default|Else))\w*\(|to_\w|toString\b)|\.(?!dig)\w+\([^(),]*,(?!\s*(?:None|null|nil)\s*\))/;
/** The same behind it: `?? 0`, `or "open"`, `.unwrap_or(0)`. */
const DEFAULTS =
  /^(?:(?:\s*as[?!]?\s+[\w.<>?]+)?[\s)]*(?:\?\?|\?:)|\s*(?:\|\||or\b))(?!\s*\(?\s*(?:throw|raise|null|nil|None|return)\b)|^(?:\.\w+\((?:[^()]|\([^()]*\))*\))*\.(?:or|or_else|unwrap_or\w*)\(/;
/** The field itself, and nothing that may put something in its place. */
const IS_FIELD = /^[\s(]*§(?!\w)[\s)!?;]*(?:\.\([\w.]+\)|as[?!]?\s[^=]*)?$/;
/** A name is emptied: a field in it is missing for sure. */
const IS_EMPTIED = /^\s*(?:None|null|nil)\b/;
/** What stands around a call that does not run for every answer. */
const CHOOSES =
  /\b(?:if|else|unless|and|or|when|for|while)\b|&&|\|\||\?\?|\?:|\?\s+(?!(?:\w+\s*)?=)/;
const isChosen = (before: string, after: string) =>
  CHOOSES.test(before) || /\b(?:if|unless|for)\b/.test(after);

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
/** The last line of a block is its value: `data = if … JSON.parse(text) end`. */
const LAST_LINE_GIVES = /^(?:ruby|elixir|rust|kotlin|swift)$/;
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
      const isField = !!access || mark === 'field';
      const isOther =
        isField &&
        (HAS_DEFAULT.test(access) ||
          DEFAULTS.test(text.slice(to + access.length)));
      done += text.slice(from, m.index);
      done += SIGN[isOther ? 'other' : isField ? 'field' : mark];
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
    /** A text that cannot be read stops here with one of these errors. */
    let canFail = false;
    let errors = '';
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
            canBeEmpty({ code, i, type: out.type }) ||
            (syntax !== 'php' &&
              !VALIDATORS.test(code.lexed.uncommented.slice(0, 5_000)))
              ? '_nothing'
              : '_verdict';
          return true;
        }
        const found = readBy({ code, fn, call: c, i, text });
        if (!found) return false;
        if (isReply && !ENVELOPE.test(c.args)) by = ANSWER;
        else {
          ({ kind, type: out.type } = found);
          errors += ` ${found.errors}`;
        }
        // `… ?? Answer("")`, `try? …`
        const [before, after] = [
          text.slice(0, c.from),
          text.slice(c.close + 1),
        ];
        const isReplaced =
          isMixed ||
          isKept(before) ||
          isChosen(before, after) ||
          DROPS_ERROR.test(after.slice(0, 40)) ||
          /\btry\?\s*$/.test(before);
        canFail = !isReplaced && canRaise(source, after, syntax);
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
    const held = (
      ['verdict', 'error', 'data', 'text', 'other', 'field'] as const
    ).find((m) => right.includes(SIGN[m]));
    const mark = held === 'field' && !IS_FIELD.test(right) ? 'other' : held;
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
      if (held === 'field' && isSecond) marks.set(name, 'ok');
      else if (mark && !isSecond) marks.set(name, mark);
      else if (isOnWay(i)) marks.delete(name);
      // `if total is None: total = 0`
      else if (
        /data|field/.test(marks.get(name) ?? '') &&
        !IS_EMPTIED.test(set?.right ?? '')
      )
        marks.set(name, 'other');
    }
    const calls = callsIn(text);
    return { text: sign, calls, isHanded, kind, isProven, canFail, errors };
  };

  const show = (i: number, does: Show['does'], more: Partial<Show> = {}) =>
    out.shows.push({ i, does, error: '', branch: [], ...more });
  /** Nothing that follows the loop uses the answer. */
  const endsWithout = (loop: number): boolean => {
    const { parent, last } = statements[loop];
    let n = last + 1;
    for (
      ;
      n <= end && statements[n].parent === parent;
      n = statements[n].last + 1
    ) {
      const { text } = statements[n];
      if (raises(text, code) || GIVES_NOTHING.test(text)) return true;
      if (TURNS.test(text) || marked(text).includes('§')) return false;
    }
    return parent === start;
  };
  /** The loop around the call that a wrong answer at `i` goes round in, when it
   * counts its tries. */
  const roundsOf = (i: number) => {
    const loop = roundOf(code, i);
    return loop !== undefined && outer.includes(loop) && isCounted(code, loop)
      ? loop
      : undefined;
  };
  /** Behind the arm, a round goes on without a use of the answer. */
  const isIdle = (arm: number, loop: number) => {
    for (let p = arm; p !== loop; p = statements[p].parent) {
      const { parent, last } = statements[p];
      let n = last + 1;
      for (; statements[n]?.parent === parent; n = statements[n].last + 1) {
        const { text } = statements[n];
        if (AFTER_TRY.test(text)) continue;
        if (TURNS.test(text) || marked(text).includes('§')) return false;
      }
    }
    return true;
  };
  /** The arm lets no wrong answer pass: it raises, or asks again until the last
   * round raises or gives nothing. */
  const isHeard = (arm: number): boolean => {
    const body = bodyOf(code, arm);
    if (raisedIn(body, code) !== undefined) return true;
    const loop = roundsOf(arm);
    const kept = childrenOf(statements, arm);
    if (loop === undefined) return false;
    // `Err(_) => continue`, `Err(_) => return a`
    const [tail] = body.length > kept.length ? body : [''];
    if (NEXT.test(tail)) return endsWithout(loop);
    if (TURNS.test(tail)) return false;
    let isLast =
      holdsInLast(code, loop, WHEN.exec(statements[arm].text)?.[1]) === false;
    for (const n of kept) {
      const c = conditionOf(code, n);
      if (c && raisedIn(c.branch, code) !== undefined)
        isLast ||= c.isIf && !!holdsInLast(code, loop, c.test);
      else if (NEXT.test(statements[n].text))
        return isLast || endsWithout(loop);
      else if (TURNS.test(statements[n].text)) return false;
    }
    return (isLast || endsWithout(loop)) && isIdle(arm, loop);
  };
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
    const before = text.slice(0, stop?.index);
    let isProven =
      !c &&
      (parts.some((p) => p.isProven) ||
        // `for (name in NAMES) requireNotNull(data[name])`: maybe never.
        (!!stop &&
          !/^for/.test(own) &&
          !isKept(before) &&
          !isChosen(before, '')));
    const set = assignmentIn(own);
    // `data = begin … end`, `runCatching { JSONObject(text) }`, or the last line
    // of an `else`: what a block gives is not followed.
    const isInside = (p: number) =>
      p > start &&
      !runsInPlace(code, p) &&
      !/^foreach\b|\.(?:each|forEach)\b/.test(statements[p].text);
    const isBare =
      LAST_LINE_GIVES.test(syntax) &&
      s.parent !== start &&
      /^\s*(?:try\s+)?§d/.test(text);
    if (kind && (isBare || around(statements, i).some(isInside)))
      out.maybe ??= i;
    if (ENVELOPE.test(own)) isReply = false;
    // An error may name the answer.
    const inner = marked(
      (c?.branch ?? []).filter((b) => !raises(b, code)).join('\n')
    );
    const isUsed = /§(?!e)/.test(inner) || parts.some((p) => p.isHanded);
    if (parts.some((p) => p.canFail))
      show(i, 'raises', { error: parts.map((p) => p.errors).join(' ') });
    const raised = c
      ? raisedIn(c.branch, code)
      : /\bthrow\s[\s\S]*/.exec(own)?.[0];
    // Go: `return a, err` in a test of a field gives back an old error.
    const isOld = /\berr$/.test(raised ?? '') && !/§[ev]/.test(test);
    const error = isOld ? undefined : raised;
    // Go: a field that is missing is an empty text.
    const asked = syntax === 'go' ? test.replace(/""/g, 'nil') : test;
    const side = c && isWay && sideOf(asked);
    if (side) {
      const isBad = (side === 'bad') === c.isIf;
      const isAnswer = /§(?!e)/.test(test);
      const next = c.branch.findIndex((b) => NEXT.test(b));
      const loop = next < 0 ? undefined : roundsOf(i);
      const goesRound =
        loop !== undefined &&
        !c.branch.slice(0, next).some((b) => TURNS.test(b)) &&
        endsWithout(loop);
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
      (x) => !KEEPS.test(x.name) && /§(?:[do]|(?!\w))/.test(marked(x.args))
    );
    const command = syntax === 'ruby' ? COMMAND.exec(text) : null;
    const [, asks = ''] = command ?? [];
    const looksAt = (x: string) =>
      [CHECKS, LACKS, HAS].some((r) => r.test(x.replace(/§o/g, '§')));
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
/** On to the next round of the innermost loop: not `continue outer`. */
export const NEXT = /^(?:continue|next)\s*[;,]?$/;
const GIVES_NOTHING = /^return\b\s*(?:(?:null|nil|None)?\s*;?$|nil\s*,)/;
/** The loop whose next round starts when statement `i` ends this one. */
export function roundOf(
  { statements, syntax }: Code,
  i: number
): number | undefined {
  return around(statements, i).find((p) => {
    const { text } = statements[p];
    return !(
      PLAIN.test(text) ||
      ARM.test(text) ||
      /^(?:if|elif|elsif|elseif|else|unless|guard)\b/.test(text) ||
      (syntax === 'rust' && /^match\b|=>/.test(text))
    );
  });
}
/** C#: `catch (JsonException) when (attempt < 2)` */
const WHEN = /\bwhen\s*(\([^{]*)/;
/** The last round of a loop: `for (i = 1; i <= 2; i++)`, `for i in range(3)`,
 * `for i in (1, 2)`, `for (i in 1..2)`. */
const LAST_ROUND: [RegExp, number][] = [
  [/^for\s*\([^;]*;\s*\$?(\w+)\s*<=\s*([\w.]+)\s*;/, 0],
  [/^for\s*\(?[^;]*;\s*\$?(\w+)\s*<\s*([\w.]+)\s*;/, 1],
  [/^for\s+(\w+)\s+in\s+range\(\s*(?:\d+\s*,\s*)?(\w+)\s*\)/, 1],
  [/^for\s+(\w+)\s+in\s+[([]\s*(?:\d+\s*,\s*)*(\d+)\s*[)\]]/, 0],
  [/^for\s*\(\s*(\w+)\s+in\s+\d+\.\.(\w+)\s*\)/, 0],
];
/** What a test of the counter of a loop says in the last round, or undefined
 * when that is not clear. */
function holdsInLast(
  code: Code,
  loop: number,
  test: string | undefined
): boolean | undefined {
  const size = (text: string) =>
    numberIn(text, (name) => numbersIn(code).get(name));
  const { text } = code.statements[loop];
  const [head, less] = LAST_ROUND.find(([form]) => form.test(text)) ?? [];
  const [, counter, bound] = head?.exec(text) ?? [];
  const [, name, sign, other] =
    /^[\s(]*\$?(\w+)\s*(={2,3}|<)\s*([\w.]+)[\s)]*$/.exec(test ?? '') ?? [];
  const last = size(bound ?? '') - (less ?? 0);
  if (!counter || name !== counter || !(last > 0) || !(size(other) > 0))
    return undefined;
  return sign === '<' ? last < size(other) : last === size(other);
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
