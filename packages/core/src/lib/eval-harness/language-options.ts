/**
 * The options of a model call in a language that is not parsed: does it ask for
 * tools, and for a fixed shape? Reads what stands in the call and what the
 * variables in it hold, and says when some of it comes from elsewhere. Pure.
 */
import {
  around,
  assignmentIn,
  boundIn,
  type Call,
  callsIn,
  holds,
  pathsIn,
  rootOf,
  valueAt,
  wordsIn,
} from './language-expressions';
import { type Code, type Fn, type Syntax } from './language-statements';

/** Options of the interfaces of models that carry no text of the user. */
export const OPTIONS =
  /^(?:model|engine|temperature|top_?[pk]|max_?\w*tokens|n|seed|stop|stream\w*|timeout|tools?|tool_?choice|functions?|response_?(?:format|schema|model|mime_?type)|text_?format|output_?(?:config|schema|format)|format|reasoning\w*|thinking|metadata|store|extra_?headers|headers|api_?key|base_?url|service_?tier|role|type|truncation|max_?retries)$/i;

/** Blanks the values of some options in a code of the same length as `raw`,
 * which still has its strings: `"model": name`, `model=name`, `.model(name)`. */
export function withoutKeys(q: {
  code: string;
  raw: string;
  keys: RegExp;
}): string {
  let { code } = q;
  for (const m of q.raw.matchAll(
    /(?<![\w.])["']?:?(\w+)["']?\s*[:=](?![:=])\s*|\.(\w+)\(/g
  )) {
    if (!q.keys.test(m[1] ?? m[2])) continue;
    const from = m.index + m[0].length;
    let depth = 0;
    let end = from;
    for (; end < code.length; end++) {
      if ('([{'.includes(code[end])) depth++;
      else if (')]}'.includes(code[end]) && --depth < 0) break;
      else if (depth === 0 && /[,;]/.test(code[end])) break;
    }
    code = code.slice(0, from) + ' '.repeat(end - from) + code.slice(end);
  }
  return code;
}

/** Calls that only put their arguments into a request or a text. */
const WRAPS =
  /^(?:new|New|from|of|of[A-Z]\w*|into|build|builder|default|str|string|String|format!?|sprintf|Sprintf|dict|json_encode|jsonEncode|encode!?|dumps|[sS]erialize|[mM]arshal|writeValueAsString|to_string|toString|ToString|to_owned|clone|as_str|strip|trim|TrimSpace|F|Text|init|collect|content|input|messages?|user|\w*(?:User|System)_?Message|New\w*(?:TextBlock|Opt|Reader|Buffer\w*|Request\w*)|newBuilder|uri|curl_\w+|addTool|data)$/;
/** `Message(…)` makes one; in these languages a method starts the same way. */
const NEEDS_NEW: ReadonlySet<Syntax> = new Set(['go', 'csharp']);

/** The call only puts what it gets into a request or a text. */
export function isWrap(c: Call, code: Code, text: string): boolean {
  if (code.named.has(c.name)) return false;
  // `prompts.build(q)` makes a text: `build` of a request gets nothing.
  if (c.name === 'build' && c.args.trim() !== '') return false;
  if (WRAPS.test(c.name) || OPTIONS.test(c.name)) return true;
  if (/^(?:context\.\w+|Uri\.parse|URI\.create)$/.test(c.path)) return true;
  if (/^option\.\p{Lu}\w*$/u.test(c.path)) return true;
  if (!/^\p{Lu}/u.test(c.name)) return false;
  return !NEEDS_NEW.has(code.syntax) || /\bnew\s*$/.test(text.slice(0, c.from));
}

/** Classes, and the modules of the two languages whose names look like those of
 * values, in front of a call: `Content.from(`, `json.dumps(`. */
const CLASSES = /\\?\p{Lu}\p{L}*\p{Ll}\p{L}*(?=(?:\.\w+[!?]?)+\s*\()/gu;
const MODULES: Partial<Record<Syntax, RegExp>> = {
  python: /(?:json|types)(?=(?:\.\w+)+\()/g,
  go: /(?:fmt|openai|anthropic|genai|param|shared|strings|json|context|http|bytes|option)(?=(?:\.\w+)+\()/g,
};
/** The variables in a text, without its classes, types and modules. */
export const valuesIn = (text: string, { syntax }: Code): string[] =>
  pathsIn(
    text
      .replace(CLASSES, ' ')
      .replace(MODULES[syntax] ?? /(?!)/, ' ')
      // `input.into()` is `input`.
      .replace(/\.\w+\(\s*\)/g, ' ')
      // Types, `<<~TEXT`, and what is before a `::`.
      .replace(
        /<<[<~-]?\p{Lu}\w*|(?<!\w)(?:\w+::)+|&?(?:map\[\w+\])?(?<![\w.])[\w.]+(?=\s?\{)|CURL\w+|(?<!\w)\w+\.(?=writeValueAsString\()/gu,
        ' '
      )
      .replace(/(?<![\w.])\p{Lu}\p{L}*\p{Ll}\p{L}*(?![\w.(])/gu, ' ')
  );

/** `json_object` promises JSON, not a shape. */
const FREE_FORMAT = /json_object|(?:format|create)\W*json_?object/i;
/** An option that takes a schema or a type, and the value that says so. */
const SHAPE =
  /(?<!\w)(?:response_?(?:schema|model)|text_?format|output_?(?:type|schema|format))["']?\]?\s*[=:(](?!=)\s*(?![\s"']|(?:None|str|dict|object)\b|\{\s*\})|json_?schema|StructuredOutput/i;
const IS_STRICT = /strict["']?\s*(?:=>|[=:(])\s*(?:[\w.]+\(\s*)?true/i;
const MAY_BE_SHAPE =
  /schema|response_?model|text_?format|output_?(?:type|format)/i;
const FORMAT_KEY = /(?<!\w)(?:response_?format|format)["']?\]?\s*[=:(]\s*/i;
const NO_TOOLS = '\\s*(?:\\[\\s*\\](?![\\w*])|(?:nil|null|None)\\b)';
const TOOLS = new RegExp(
  `(?<!\\w)(?:tools|functions|tool_?choice|tool_?config)["']?\\]?\\s*(?:=>|[=:](?![=>]))(?!${NO_TOOLS})|(?:addTool|\\.tools|Tools\\.Add\\w*)\\s*\\(`,
  'i'
);
const DECLARES_TOOLS = /^(?:\w*tools?|functions?|tool_?config)$/i;
/** Options and inputs that say nothing of tools or a shape: what they hold need
 * not be seen. */
const OTHERS =
  /^(?:model\w*|engine|temperature|top_?[pk]|max_?\w*|n|seed|stop\w*|stream\w*|timeout\w*|reasoning\w*|thinking|metadata|store|\w*headers?|api_?key|base_?url|service_?tier|truncation|user|input|prompt|messages?|contents?|system\w*|instructions|addUserMessage|uri)$/i;
const NAMED = /^(?:\w*tools?|functions?|tool_?\w+|response_?\w+|format)$/i;
const TEXT_TYPE =
  /^[&*]*(?:str|string|String|int\d*|float\d*|bool|char|&?'\w+\s+str|list\[.*\]|List<.*>|IEnumerable<.*>|\[\][\w.]*Message\w*|Vec<.*>|context\.Context|CancellationToken)\??\s*$/;
const TEXT_NAME =
  /^(?:ctx|context|cancel\w*|ct|q|query|question|\w*[pP]rompt\w*|\w*[mM]essages?|input\w*|text|model\w*|content|msgs?|history|\w*(?:url|endpoint))$/i;
/** `opts.pop("tools")`, `del opts["tools"]`, `unset($opts['tools'])` */
const TAKES_OUT = /\b(?:del|pop|remove\w*|clear)\b/i;

export interface Options {
  /** The code of all options seen, with the names in its strings. */
  text: string;
  /** Some of them cannot be read here. */
  isOpen: boolean;
  /** Those come from a parameter or from another file. */
  isGiven: boolean;
  /** Not every call has all of them: a branch sets one, or they are set again
   * or taken out. */
  isMixed: boolean;
}

/** A prompt may speak of tools and formats: only names stay in quotes. */
const withoutProse = (text: string) =>
  text.replace(/(["'`])([^\n]*?)\1/g, (all, sign: string, inner: string) =>
    /^[\w.:-]*$/.test(inner) ? all : sign + sign
  );

/** Reads the options of a call and of the variables it names. */
export function optionsOf(q: {
  code: Code;
  fn: Fn | undefined;
  /** The statement that makes the call, and what stands in its brackets. */
  at: number;
  from: number;
  to: number;
}): Options {
  const { code, fn, at } = q;
  const { statements, lexed } = code;
  const start = fn?.index ?? 0;
  const out = { text: '', isOpen: false, isGiven: false, isMixed: false };
  const names: string[] = [];
  const read = (from: number, to: number) => {
    const raw = lexed.uncommented.slice(from, to);
    const cut = (text: string, keys: RegExp) =>
      withoutKeys({ code: text, raw, keys });
    out.text += `\n${withoutProse(cut(raw, OTHERS))}`;
    // What tools or a shape hold need not be seen either.
    const text = cut(cut(code.text.slice(from, to), OTHERS), NAMED);
    if (!callsIn(text).every((c) => isWrap(c, code, text)))
      out.isOpen = out.isGiven = true;
    names.push(...valuesIn(text, code));
  };
  read(q.from, q.to);
  // Grows while it is read.
  for (const [n, path] of names.entries()) {
    if (names.indexOf(path) < n) continue;
    const name = rootOf(path);
    const type = fn?.params.find((p) => p.name === name)?.type;
    const isText = type
      ? TEXT_TYPE.test(type)
      : TEXT_NAME.test(path.replace(/^.*\./, ''));
    let isKnown = false;
    /** A loop gives it: one of many texts. */
    let isLooped = false;

    for (let i = start; i < at; i++) {
      const s = statements[i];
      if (!wordsIn(s.text).includes(name)) continue;
      isLooped =
        /^for/.test(s.text) && boundIn(s.text, code.syntax).includes(name);
      if (isLooped) continue;
      const set = assignmentIn(s.text);
      if (set && !set.names.some((x) => rootOf(x) === name)) continue;
      const isNew = !!set && !set.adds;
      // `opts["tools"] = …` in a branch, `add_tools(opts)`
      out.isMixed ||=
        TAKES_OUT.test(s.text) ||
        (isNew && isKnown) ||
        around(statements, i).some((p) => !holds(statements, p, at));
      isKnown ||= isNew;
      const { from, to } = valueAt(code, i);
      if (isText && !set) continue;
      read(isNew ? from : s.at, to);
      // `.apply { … }`
      out.isOpen ||= s.last > i;
    }
    if (isKnown || isText) continue;
    out.isOpen = true;
    out.isGiven ||= !isLooped;
  }
  return out;
}

export const asksForTools = (o: Options) => TOOLS.test(o.text);

/** The answer that the options ask for: `fixed` with a schema or a type, `loose`
 * with a schema that the provider does not promise to keep, `json` for any
 * JSON, `unseen` when the format is set to something else. */
export function shapeOf(
  o: Options
): 'fixed' | 'loose' | 'json' | 'none' | 'unseen' {
  const text = withoutKeys({ code: o.text, raw: o.text, keys: DECLARES_TOOLS });
  if (SHAPE.test(text)) {
    if (/strict["']?\s*[=:]>?\s*false/i.test(text)) return 'unseen';
    return /(?<!model_)json_?schema/i.test(text) && !IS_STRICT.test(text)
      ? 'loose'
      : 'fixed';
  }
  if (FREE_FORMAT.test(text)) return 'json';
  const m = FORMAT_KEY.exec(text);
  if (!m) return MAY_BE_SHAPE.test(text) ? 'unseen' : 'none';
  const rest = text.slice(m.index + m[0].length).slice(0, 200);
  if (/^["']json["']/.test(rest)) return 'json';
  if (/^(?:["']{2}|None|nil|null)|^[^,\n]*\btext\b/i.test(rest)) return 'none';
  // `response_format=Answer`: a class is a shape.
  return /^\p{Lu}\p{L}*\p{Ll}[\p{L}\p{N}]*\b(?!\.?\w*\()/u.test(rest)
    ? 'fixed'
    : 'unseen';
}
