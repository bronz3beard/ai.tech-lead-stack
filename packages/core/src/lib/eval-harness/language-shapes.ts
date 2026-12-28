/**
 * What reading JSON into a type proves in the languages that are not parsed:
 * does it stop when a field of the answer is missing? Pure.
 */
import { type Call } from './language-expressions';
import {
  closing,
  type Code,
  type Fn,
  split,
  type Syntax,
} from './language-statements';

/** `free`: any JSON passes. `lax`: it goes into a type that also takes an
 * answer with missing fields. `strict`: a missing field is an error. `unseen`:
 * this file does not show it. */
export type Kind = 'free' | 'lax' | 'strict' | 'unseen';

const READS_FREE =
  /(?:^|[.:])(?:(?:json|orjson|ujson)\.loads?|JSON\.parse!?|Oj\.load|json_decode|jsonDecode|json\.decode|(?:Jason|JSON|Poison)\.decode!?|readTree|JSONObject|parseString|parseToJsonElement|JsonDocument\.Parse(?:Async)?|JsonNode\.Parse|J(?:Object|Token)\.Parse|JSONSerialization\.jsonObject)$/;
const READS_TYPED =
  /[.:](?:Unmarshal|Decode|Deserialize(?:Async|Object)?|readValue|treeToValue|fromJson|from_(?:str|slice)|decode(?:FromString)?)$/;
const FREE_TYPE =
  /^(?:map\[string\](?:any|interface\{\}|string)$|(?:JsonNode|JsonObject|JsonElement|JObject|dynamic|(?:serde_json::)?Value)$|(?:\w+\.)*(?:I?Dictionary|(?:Hash)?Map)\b)/;

interface Shown {
  /** The statement that declares each type. */
  types: Map<string, number>;
  kinds: Map<string, Kind>;
  /** The options of the JSON reader that make it stricter. */
  options: string;
  /** The rules of a validator are data. Here they stand without the word
   * `required`: an answer without a single field passes. */
  canBeEmpty: boolean;
}
const shown = new WeakMap<Code, Shown>();
/** What a file says about its types, read once. */
export function shownIn(code: Code): Shown {
  const known = shown.get(code);
  if (known) return known;
  const types = new Map<string, number>();
  for (const [i, { text }] of code.statements.entries()) {
    const type = /(?<!\w)(?:class|struct|record|type)\s+(\w+)/.exec(text)?.[1];
    if (type && !types.has(type)) types.set(type, i);
  }
  const all = code.lexed.uncommented;
  const canBeEmpty =
    /\bproperties\b|\bfields\.[A-Z]|\bValidator::make\(/.test(all) &&
    !/\brequired\b/.test(all);
  const options =
    all.match(/\bFAIL_ON_\w+\b(?!\s*,\s*false)/g)?.join(' ') ?? '';
  const out = { types, kinds: new Map(), options, canBeEmpty };
  shown.set(code, out);
  return out;
}
/** Whether a type of the file refuses an answer without one of its fields. */
function kindOf(code: Code, type: string): Kind {
  const { types, kinds, options } = shownIn(code);
  if (FREE_TYPE.test(type)) return 'free';
  const at = types.get(type);
  if (at === undefined) return 'unseen';
  const known = kinds.get(type);
  if (known) return known;
  const s = code.statements[at];
  const text = code.lexed.uncommented.slice(s.at, s.end);
  let kind = refuses(code.syntax, text, options);
  // It may look at its fields by itself.
  if (
    kind === 'lax' &&
    /\bthrow\b|\brequire\w*\(|@\w*Not|\[(?:Json)?Required|Required\s*[=.]|validate:"/.test(
      text
    )
  )
    kind = 'unseen';
  kinds.set(type, kind);
  return kind;
}
function refuses(syntax: Syntax, text: string, options: string): Kind {
  const open = text.search(syntax === 'kotlin' ? /\(/ : /\{/);
  const inner = text.slice(open + 1, closing(text, open));
  // Fields without a comma between them.
  const lines = (syntax === 'python' ? text : inner).replace(/\n/g, ',');
  /** Every field has to be there; with an optional one nobody can tell whether
   * the code needs it. */
  const needs = (optional: RegExp, list = inner): Kind => {
    const fields = split(list).filter((f) => /:/.test(f));
    const open = fields.filter((f) => optional.test(f)).length;
    return open === 0 ? 'strict' : open < fields.length ? 'unseen' : 'lax';
  };
  const has = (option: RegExp, where: string): Kind =>
    option.test(where) ? 'strict' : 'lax';
  switch (syntax) {
    case 'rust':
      return /\bserde\([^)]*\bdefault\b/.test(text.slice(0, open))
        ? 'lax'
        : needs(/:\s*Option\s*<|\bdefault\b/);
    case 'swift':
      return /\binit\s*\(/.test(inner) ? 'unseen' : needs(/\?/, lines);
    case 'kotlin':
      // Jackson makes 0 of a missing number, unless an option says no.
      return needs(
        /NULL_FOR_PRIMITIVES/.test(options)
          ? /\?|=/
          : /\?|=|:\s*(?:Int|Long|Double|Float|Boolean)\b/
      );
    case 'csharp':
      return has(/\brequired\b/, text);
    case 'java':
      return has(/(?:NULL|MISSING)_CREATOR_PROPERTIES/, options);
    case 'go':
      return 'lax';
    case 'python':
      if (!/\(\s*(?:\w+\.)?BaseModel\b/.test(text)) return 'unseen';
      return needs(/=/, lines.slice(lines.indexOf(':') + 1));
    default:
      return 'unseen';
  }
}

interface ReadQuery {
  code: Code;
  fn: Fn | undefined;
  call: Call;
  /** The statement of the call. */
  text: string;
}
/** The type a read gives, from the call or from the variable it fills. */
function typeOfRead({ code, fn, call, text }: ReadQuery): string {
  if (call.type) return call.type;
  const last = split(call.args).at(-1) ?? '';
  switch (code.syntax) {
    case 'go': {
      const name = /^&(\w+)$/.exec(last)?.[1];
      const form = new RegExp(
        `^(?:var\\s+${name}\\s+|${name}\\s*:=\\s*&?)((?:map\\[string\\])?(?:interface\\{\\}|[\\w.]+))`
      );
      const { statements } = code;
      const start = fn?.index ?? 0;
      const end = statements[start].last;
      for (let i = start; name && i <= end; i++) {
        const type = form.exec(statements[i].text)?.[1];
        if (type) return type;
      }
      return '';
    }
    case 'rust':
      // `Ok(from_str(…)?)` gives what the function gives.
      return (
        (/^(?:return\s+)?Ok\(/.test(text)
          ? /->\s*(?:\w+::)*Result<\s*(\w+)/.exec(
              code.statements[fn?.index ?? 0].text
            )
          : /^let\s+(?:mut\s+)?\w+\s*:\s*([^=]+?)\s*=/.exec(text))?.[1] ?? ''
      );
    case 'java':
    case 'kotlin':
      if (/TypeReference<(?:Hash)?Map/.test(call.args)) return 'Map';
      return /([\w.]+)(?:::|\.)class\b/.exec(last)?.[1] ?? '';
    case 'swift':
      return /^\s*([\w.]+)\.self/.exec(call.args)?.[1] ?? '';
    default:
      return '';
  }
}
/** They get the whole answer and stop with an error when it does not fit. */
const VALIDATES =
  /(?:^|[.:])(?:model_validate(?:_json)?|parse_(?:raw|obj)|validate_(?:json|python)|jsonschema\.validate|JSON::Validator\.validate!|ValidateAndThrow(?:Async)?)$|^\w*[sS]chema\w*\(.*\)\.load$/;

/** What a call does with JSON it is given, or null when it reads none. */
export function readBy(q: ReadQuery): Kind | null {
  const { code, call } = q;
  if (VALIDATES.test(call.path)) {
    // `Answer.model_validate`, `TypeAdapter(list[Answer]).validate_json`
    const type = /([A-Z]\w*)[\])]*\.\w+$/.exec(call.path)?.[1] ?? '';
    const { types, canBeEmpty } = shownIn(code);
    if (/\bpartial\s*=/.test(call.args) || canBeEmpty) return 'unseen';
    return types.has(type) ? kindOf(code, type) : 'strict';
  }
  if (READS_FREE.test(call.path)) return 'free';
  if (/^\s*\*\*/.test(call.args)) return kindOf(code, call.path);
  if (!READS_TYPED.test(call.path)) return null;
  if (code.syntax === 'php') return null;
  return /gson/i.test(call.path) ? 'lax' : kindOf(code, typeOfRead(q));
}
