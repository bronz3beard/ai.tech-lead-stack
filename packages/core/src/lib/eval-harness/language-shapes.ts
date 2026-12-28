/**
 * What reading JSON into a type proves in the languages that are not parsed:
 * does it stop when a field of the answer is missing? Pure.
 */
import { assignmentIn, type Call, wordsIn } from './language-expressions';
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
  /** The statement that declares each type, and those that set each name. */
  types: Map<string, number>;
  sets: Map<string, number[]>;
  /** The types with a reader of their own in this file. */
  ownReader: Set<string>;
  /** The options that make the reader of a mapper stricter. */
  options: Set<string>;
  hasRules: boolean;
  kinds: Map<string, Kind>;
}
/** Go, Rust, Swift, and the converters of the others. */
const OWN_READER =
  /\bfunc\s*\(\s*\w+\s+\*?(\w+)\)\s*UnmarshalJSON\b|\bDeserialize<[^>]*>\s+for\s+(\w+)|\bextension\s+(\w+)\s*:[^{\n]*Decodable|(?:JsonConverter|JsonDeserializer|StdDeserializer|KSerializer)<(\w+)>/g;
const shown = new WeakMap<Code, Shown>();
/** What a file says about its types, read once. */
function shownIn(code: Code): Shown {
  const known = shown.get(code);
  if (known) return known;
  const types = new Map<string, number>();
  const sets = new Map<string, number[]>();
  for (const [i, { text }] of code.statements.entries()) {
    const type = /(?<!\w)(?:class|struct|record|type)\s+(\w+)/.exec(text)?.[1];
    if (type && !types.has(type)) types.set(type, i);
    for (const name of assignmentIn(text)?.names ?? [])
      sets.set(name, [...(sets.get(name) ?? []), i]);
  }
  const ownReader = new Set(
    [...code.text.matchAll(OWN_READER)].map((m) => m.slice(1).find(Boolean)!)
  );
  const options = new Set(code.text.match(/\b(?:FAIL_ON|Respect)\w+/g));
  const hasRules = /\bproperties\b|\bfields\.[A-Z]|\bValidator::make\(/.test(
    code.lexed.uncommented
  );
  const out = { types, sets, ownReader, options, hasRules, kinds: new Map() };
  shown.set(code, out);
  return out;
}

/** What the mapper that reads does with an option: `strict` when it is set on
 * that mapper, `unseen` when the file has it somewhere else, `lax` when not. */
function optionOf({ code, call }: ReadQuery, name: RegExp): Kind {
  const { options, sets } = shownIn(code);
  if (![...options].some((o) => name.test(o))) return 'lax';
  const mapper = /^(?:this\.)?(\w+)\.\w+$/.exec(call.path)?.[1] ?? '';
  const where = [
    call.path,
    ...(sets.get(mapper) ?? []).map((i) => code.statements[i].text),
  ].join('\n');
  const own = `\\([^()]*(?:${name.source})`;
  const isOn = new RegExp(`\\benable${own}|\\bconfigure${own}\\s*,\\s*true`);
  const isOff = new RegExp(`\\bdisable${own}|\\bconfigure${own}\\s*,\\s*f`);
  return isOn.test(where) && !isOff.test(where) ? 'strict' : 'unseen';
}
/** Whether a type of the file refuses an answer without one of its fields. */
function kindOf(q: ReadQuery, type: string): Kind {
  const { code, call } = q;
  const { types, kinds, ownReader } = shownIn(code);
  if (FREE_TYPE.test(type)) return 'free';
  const at = types.get(type);
  if (at === undefined || ownReader.has(type)) return 'unseen';
  const isJackson = /\.(?:readValue|treeToValue)$/.test(call.path);
  const key = isJackson ? `${call.path} ${type}` : type;
  const known = kinds.get(key);
  if (known) return known;
  const s = code.statements[at];
  const text = code.lexed.uncommented.slice(s.at, s.end);
  let kind = refuses({ ...q, text: code.text.slice(s.at, s.end), isJackson });
  // It may look at its fields by itself.
  if (LOOKS_AT_FIELDS.test(text)) kind = 'unseen';
  kinds.set(key, kind);
  return kind;
}
const LOOKS_AT_FIELDS =
  /\bthrow\b|\brequire\w*\(|@Not(?:Null|Blank|Empty)\b|\[(?:Json)?Required|Required\s*[=.]|validate:"(?!omitempty|-|")|(?:Converter|Deserialize|[sS]erializ\w+)\s*\(\s*(?:typeof|using|with)\b|_validator\b/;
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
      if (!isJackson) return needs(/\?|=/);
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
      if (/\(\s*(?:\w+\.)?Schema\b/.test(text))
        return needs(/^(?!.*\brequired\s*=\s*True)/, body, /=/) === 'strict'
          ? 'strict'
          : 'unseen';
      if (!/\(\s*(?:\w+\.)?BaseModel\b/.test(text)) return 'unseen';
      return needs(/=/, body);
    }
    default:
      return 'unseen';
  }
}

const REQUIRED =
  /\brequired\b["']?\s*(?:=>|[:=])\s*(?!\[\s*\]|[fF]alse|\()|["'|]required\b(?!["']\s*(?:=>|:))/;
/** The rules of a validator are data. This file has some, and those that the
 * call names say of no field that it is `required`: `{}` passes. */
export function canBeEmpty(code: Code, i: number, call: Call): boolean {
  const { sets, types, hasRules } = shownIn(code);
  if (!hasRules) return false;
  const { statements, lexed } = code;
  // Grows while it is read.
  const seen = new Set([i]);
  for (const n of seen) {
    const { at, end } = statements[n];
    if (REQUIRED.test(lexed.uncommented.slice(at, end))) return false;
    const text = n === i ? `${call.path} ${call.args}` : statements[n].text;
    for (const word of seen.size < 9 ? wordsIn(text) : [])
      for (const m of [...(sets.get(word) ?? []), types.get(word)])
        if (m !== undefined) seen.add(m);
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
      return /(?<![\w.])([\w.]+)(?:::|\.)class\b/.exec(last)?.[1] ?? '';
    case 'swift':
      return /^\s*([\w.]+)\.self/.exec(call.args)?.[1] ?? '';
    default:
      return '';
  }
}
/** They get the whole answer and stop with an error when it does not fit. */
const VALIDATES =
  /(?:^|[.:])(?:model_validate(?:_json)?|parse_(?:raw|obj)|validate_(?:json|python)|jsonschema\.validate|JSON::Validator\.validate!|ValidateAndThrow(?:Async)?)$|^\w*Schema\(\)\.load$/;

/** What a call does with JSON it is given, or null when it reads none. */
export function readBy(q: ReadQuery): { kind: Kind; type: string } | null {
  const { code, call, i } = q;
  const into = (type: string) => ({ kind: kindOf(q, type), type });
  if (VALIDATES.test(call.path)) {
    // `Answer.model_validate`, `TypeAdapter(list[Answer]).validate_json`
    const type =
      /(?<!\w)([A-Z]\w*)(?:\(\))?[\])]*\.\w+$/.exec(call.path)?.[1] ?? '';
    const isLoose =
      /\bpartial\s*=/.test(call.args) || (!type && canBeEmpty(code, i, call));
    if (isLoose) return { kind: 'unseen', type };
    return type ? into(type) : { kind: 'strict', type };
  }
  if (READS_FREE.test(call.path)) return { kind: 'free', type: '' };
  if (/^\s*\*\*/.test(call.args))
    return shownIn(code).types.has(call.path) ? into(call.path) : null;
  if (!READS_TYPED.test(call.path)) return null;
  if (code.syntax === 'php') return null;
  const found = into(typeOfRead(q));
  // Gson never misses a field.
  return /gson/i.test(call.path) && found.kind === 'strict'
    ? { ...found, kind: 'lax' }
    : found;
}
