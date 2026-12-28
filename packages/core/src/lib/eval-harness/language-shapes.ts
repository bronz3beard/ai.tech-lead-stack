/**
 * What reading JSON into a type proves in the languages that are not parsed:
 * does it stop when a field of the answer is missing? Pure.
 */
import { assignmentIn, type Call, wordsIn } from './language-expressions';
import {
  addTo,
  closing,
  type Code,
  type Fn,
  split,
} from './language-statements';

/** `free`: any JSON passes. `lax`: it goes into a type that also takes an
 * answer with missing fields. `strict`: a missing field is an error. `unseen`:
 * this file does not show it. */
export type Kind = 'free' | 'lax' | 'strict' | 'unseen';

const READS_FREE =
  /(?:^|[.:])(?:(?:json|orjson|ujson)\.loads?|JSON\.parse!?|Oj\.load|json_decode|jsonDecode|json\.decode|(?:Jason|JSON|Poison)\.decode!?|readTree|JSONObject|parseString|parseToJsonElement|JsonDocument\.Parse|JsonNode\.Parse|J(?:Object|Token)\.Parse|JSONSerialization\.jsonObject)$/;
const READS_TYPED =
  /[.:](?:Unmarshal|Decode|Deserialize(?:Async|Object)?|readValue|treeToValue|fromJson|from_(?:str|slice)|decode(?:FromString)?)$/;
const FREE_TYPE =
  /^(?:map\[string\](?:any|interface\{\}|string)$|(?:JsonNode|JsonObject|JsonElement|JObject|dynamic|(?:serde_json::)?Value)$|(?:I?Dictionary|(?:Hash)?Map)\b)/;

interface Shown {
  /** The statements that declare each type, and that set each name. */
  types: Map<string, number[]>;
  sets: Map<string, number[]>;
  /** The types with a reader of their own in this file. */
  ownReader: Set<string>;
  /** The options that make the reader of a mapper stricter. */
  options: Set<string>;
  hasRules: boolean;
  kinds: Map<string, Kind>;
  /** Whether the rules in a statement refuse a missing field. */
  refusing: Map<number, boolean>;
  /** The same for the validators that the file declares, in C#. */
  hasLaxValidator: boolean;
}
/** A JSON schema or the rules of Laravel. */
const HAS_RULES =
  /\bproperties\b|\bValidator::make\(|\brequired\\?["']?\s*(?:=>|:)\s*(?:\[|%w)|\btype\\?["']?\s*(?:=>|:)\s*\\?["'](?:object|array)\b/;
/** Go, Rust, Swift, and the converters of the others. */
const OWN_READER =
  /\bfunc\s*\(\s*\w+\s+\*?(\w+)\)\s*UnmarshalJSON\b|\bDeserialize<[^>]*>\s+for\s+(\w+)|\bextension\s+(\w+)\s*:[^{\n]*Decodable|(?:JsonConverter|JsonDeserializer|StdDeserializer|KSerializer)<(\w+)>/g;
const shown = new WeakMap<Code, Shown>();
/** What a file says about its types, read once. */
function shownIn(code: Code): Shown {
  const known = shown.get(code);
  if (known) return known;
  const types = new Map<string, number[]>();
  const sets = new Map<string, number[]>();

  for (const [i, { text }] of code.statements.entries()) {
    const type = /(?:class|struct|record|type)\s+(\w+)/.exec(text)?.[1];
    if (type) addTo(types, type, i);
    for (const name of assignmentIn(text)?.names ?? []) addTo(sets, name, i);
  }
  const ownReader = new Set(
    [...code.text.matchAll(OWN_READER)].map((m) => m.slice(1).find(Boolean)!)
  );
  const options = new Set(code.text.match(/\b(?:FAIL_ON|Respect)\w+/g));
  const hasRules = HAS_RULES.test(code.lexed.uncommented);
  const hasLaxValidator =
    /\bAbstractValidator</.test(code.text) &&
    !/\.Not(?:Empty|Null)\(/.test(code.text);
  const out = {
    ...{ types, sets, ownReader, options, hasRules, hasLaxValidator },
    kinds: new Map(),
    refusing: new Map(),
  };
  shown.set(code, out);
  return out;
}

/** What the mapper that reads does with an option: `strict` when it is set on
 * that mapper, `unseen` when the file has it somewhere else, `lax` when not. */
function optionOf({ code, call }: ReadQuery, name: RegExp): Kind {
  const { options, sets } = shownIn(code);
  if (![...options].some((o) => name.test(o))) return 'lax';
  const mapper = /^(\w+)\.\w+$/.exec(call.path)?.[1] ?? '';

  const own = `\\([^()]*(?:${name.source})`;
  const isOn = new RegExp(`\\benable${own}|\\bconfigure${own}\\s*,\\s*true`);
  const all = sets.get(mapper)?.map((i) => code.statements[i].text);
  return (all ?? [call.path]).every((t) => isOn.test(t)) ? 'strict' : 'unseen';
}
/** Whether a type of the file refuses an answer without one of its fields. */
function kindOf(q: ReadQuery, type: string): Kind {
  const { code, call } = q;
  const { types, kinds, ownReader } = shownIn(code);
  if (FREE_TYPE.test(type)) return 'free';
  const all = types.get(type);
  if (!all || ownReader.has(type)) return 'unseen';
  const isJackson = /\.(?:readValue|treeToValue)$/.test(call.path);
  // Two readers may see one type in two ways.
  const key = `${call.path} ${type}`;
  const known = kinds.get(key);
  if (known) return known;
  const found = new Set(
    all.map((i) => {
      const { at, end } = code.statements[i];
      // It may look at its fields by itself.
      return LOOKS_AT_FIELDS.test(code.lexed.uncommented.slice(at, end))
        ? 'unseen'
        : refuses({ ...q, text: code.text.slice(at, end), isJackson });
    })
  );
  // Two types of one name: nobody can tell which it is.
  const kind = found.size > 1 ? 'unseen' : [...found][0];

  kinds.set(key, kind);
  return kind;
}
const LOOKS_AT_FIELDS =
  /\bthrow\b|\brequire\w*\(|@Not(?:Null|Blank|Empty)\b|\[(?:Json)?Required|Required\s*[=.]|validate:"(?!omitempty|-|")|\(\s*(?:typeof|using|with)\b|_validator\b/;
/** `text` is the code of the type. */
function refuses(q: ReadQuery & { isJackson: boolean }): Kind {
  const { text, isJackson } = q;
  const { syntax } = q.code;
  const open = text.search(syntax === 'kotlin' ? /\(/ : /\{/);
  const inner = text.slice(open + 1, closing(text, open));
  // Fields without a comma between them.
  const lines = (syntax === 'python' ? text : inner).replace(/\n/g, ',');
  /** Every field has to be there; with an optional one nobody can tell whether
   * the code needs it. */
  const needs = (optional: RegExp, list = inner, isField = /:/): Kind => {
    const fields = split(list).filter((f) => isField.test(f));
    const open = fields.filter((f) => optional.test(f)).length;
    if (fields.length === 0) return 'unseen';
    return open === 0 ? 'strict' : open < fields.length ? 'unseen' : 'lax';
  };
  switch (syntax) {
    case 'rust':
      return /\bserde\([^)]*\bdefault\b/.test(text.slice(0, open))
        ? 'lax'
        : needs(/:\s*Option\s*<|\bdefault\b/);
    case 'swift':
      return /\binit\s*\(/.test(inner) ? 'unseen' : needs(/\?/, lines);
    case 'kotlin': {
      // `null` passes for a `String?`, and yet the field has to be there.
      if (!isJackson) {
        const kind = needs(/=/);
        return kind === 'strict' && inner.includes('?') ? 'unseen' : kind;
      }
      // Jackson makes 0 of a missing number, unless an option says no.
      const option = optionOf(q, /NULL_FOR_PRIMITIVES/);
      const kind = needs(
        option === 'strict'
          ? /\?|=/
          : /\?|=|:\s*(?:Int|Long|Double|Float|Boolean)\b/
      );
      return kind === 'lax' ? option : kind;
    }
    case 'csharp': {
      const members = inner.match(/\bpublic\s[^;{}()]*\{/g) ?? [];
      const own = members.filter((m) => /\brequired\s/.test(m)).length;
      if (own > 0) return own === members.length ? 'strict' : 'unseen';
      return shownIn(q.code).options.size > 0 ? 'unseen' : 'lax';
    }
    case 'java': {
      const option = optionOf(q, /(?:NULL|MISSING)_CREATOR_PROPERTIES/);
      return option === 'strict' && !/\brecord\b/.test(text)
        ? 'unseen'
        : option;
    }
    case 'go':
      return 'lax';
    case 'python': {
      const body = lines.slice(lines.indexOf(':') + 1);
      if (/\(\s*Schema\b/.test(text))
        return needs(/^(?!.*\brequired\s*=\s*True)/, body, /=/) === 'strict'
          ? 'strict'
          : 'unseen';
      if (!/\(\s*BaseModel\b/.test(text)) return 'unseen';
      return needs(/=/, body, /^\w+\s*:\s*\S/);
    }
    default:
      return 'unseen';
  }
}

/** A JSON schema names the fields that have to be there: `"required": ["n"]`. */
const NAMES_REQUIRED =
  /\brequired\b\\?["']?\s*(?:=>|[:=])\s*(?:\[|%w[[(])\s*\\?["':\w]/;
/** Laravel: `'n' => 'required|string'`. Not that of a list, which may be empty:
 * `'items.*.n' => 'required'`. */
const RULE = /["'][^"'*]+["']\s*=>\s*(\[[^\]]*\]|["'][^"']*["'])/g;
/** Go: `validate:"required"`. */
const TAG = /validate:"required[,"]/;
/** Whether the rules in statement `n` refuse an answer without a field. */
function refusesMissing(code: Code, n: number): boolean {
  const { refusing } = shownIn(code);
  const known = refusing.get(n);
  if (known !== undefined) return known;
  const { at, end } = code.statements[n];
  const text = code.lexed.uncommented.slice(at, end);
  const isIt =
    code.syntax === 'php'
      ? [...text.matchAll(RULE)].some(
          ([, rule]) =>
            /["'|]required["'|]/.test(rule) && !/\bsometimes\b/.test(rule)
        )
      : TAG.test(text) || NAMES_REQUIRED.test(atTop(text));
  refusing.set(n, isIt);
  return isIt;
}
/** What stands in the outer braces only. */
function atTop(text: string): string {
  let depth = 0;
  let top = '';
  for (const c of text) {
    if (c === '{') depth++;
    if (depth < 2) top += c;
    if (c === '}') depth--;
  }
  return top;
}
/** The rules of a validator are data. This file has some, and those that the
 * call names say of no field that it has to be there: `{}` passes. */
export function canBeEmpty(q: {
  code: Code;
  i: number;
  /** The type that the answer was read into. */
  type?: string;
}): boolean {
  const { code, i, type = '' } = q;
  const { sets, types, hasRules } = shownIn(code);
  if (code.syntax === 'go') {
    const own = types.get(type) ?? [];
    return own.length > 0 && !own.some((n) => refusesMissing(code, n));
  }
  if (!hasRules) return false;
  // Grows while it is read.
  const seen = new Set([i]);
  for (const n of seen) {
    if (refusesMissing(code, n)) return false;
    for (const word of seen.size < 9 ? wordsIn(code.statements[n].text) : [])
      for (const map of [sets, types])
        for (const m of map.get(word) ?? []) seen.add(m);
  }
  return true;
}

interface ReadQuery {
  code: Code;
  fn: Fn | undefined;
  call: Call;
  /** The statement of the call, and its text. */
  i: number;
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
      for (let i = start; i <= end; i++) {
        const type = form.exec(statements[i].text)?.[1];
        if (type) return type;
      }
      return '';
    }
    case 'rust':
      // `Ok(from_str(…)?)` gives what the function gives.
      return (
        (/^Ok\(/.test(text)
          ? /->\s*Result<\s*(\w+)/.exec(code.statements[fn?.index ?? 0].text)
          : /^let\s+\w+\s*:\s*([^=]+?)\s*=/.exec(text))?.[1] ?? ''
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
  /(?:^|[.:])(?:model_validate(?:_json)?|parse_(?:raw|obj)|validate_(?:json|python)|jsonschema\.validate|JSON::Validator\.validate!)$|^\w*Schema\(\)\.load$/;

/** What the readers and validators raise for an answer that does not fit, with
 * the errors that cover it. */
const ERRORS: [RegExp, string][] = [
  [/^(?:or|u)?json\.loads?$/, 'JSONDecodeError ValueError'],
  [/^jsonschema\.|Schema\(\)\.load$/, 'ValidationError'],
  [/^(?:JSON|Oj)\.(?:parse!?|load)$/, 'ParserError StandardError'],
  [/validate!$/, 'ValidationError StandardError'],
  [/ValidateAndThrow$/, 'ValidationException'],
  [/json_decode$/, 'JsonException Throwable'],
  [/[jJ]son\.?[dD]ecode$/, 'FormatException'],
  [
    /\.(?:readTree|readValue|treeToValue)$/,
    'JsonProcessingException JacksonException Throwable',
  ],
  [/JSONObject$/, 'JSONException RuntimeException Throwable'],
  [
    /\.(?:parseToJsonElement|decodeFromString)$/,
    'SerializationException RuntimeException Throwable',
  ],
  [/\.(?:Deserialize\w*|Parse)$/, 'JsonException'],
  [/\.decode$/, 'DecodingError'],
  [/model_validate|parse_|validate_|^\w+$/, 'ValidationError ValueError'],
];
const errorsOf = (path: string) =>
  ERRORS.find(([reader]) => reader.test(path))?.[1] ?? '';

/** What a call does with JSON it is given, or null when it reads none. */
export function readBy(q: ReadQuery): Read | null {
  const read = readInto(q);
  return read && { ...read, errors: errorsOf(q.call.path) };
}
interface Read {
  kind: Kind;
  type: string;
  errors: string;
}
function readInto(q: ReadQuery): Omit<Read, 'errors'> | null {
  const { code, call, i } = q;
  const into = (type: string) => ({ kind: kindOf(q, type), type });
  if (/ValidateAndThrow$/.test(call.path)) {
    const { hasLaxValidator } = shownIn(code);
    return { kind: hasLaxValidator ? 'unseen' : 'strict', type: '' };
  }
  if (VALIDATES.test(call.path)) {
    // `Answer.model_validate`, `TypeAdapter(list[Answer]).validate_json`
    const type = /\b([A-Z]\w*)(?:\(\))?[\])]*\.\w+$/.exec(call.path)?.[1] ?? '';
    const isLoose =
      /\bpartial\s*=|(?:Union|Optional)\[|\|/.test(call.path + call.args) ||
      canBeEmpty({ code, i });
    if (type && !isLoose) return into(type);
    // `loose.model_validate(…)`: nobody sees the type.
    const isOfType = /(?:model_validate|parse|validate_)\w*$/.test(call.path);
    return { kind: isLoose || isOfType ? 'unseen' : 'strict', type };
  }
  if (READS_FREE.test(call.path)) return { kind: 'free', type: '' };
  if (/^\s*\*\*/.test(call.args))
    return shownIn(code).types.has(call.path) ? into(call.path) : null;
  if (!READS_TYPED.test(call.path)) return null;
  const found = into(typeOfRead(q));
  // Gson never misses a field.
  return /gson/i.test(call.path) && found.kind === 'strict'
    ? { ...found, kind: 'lax' }
    : found;
}
