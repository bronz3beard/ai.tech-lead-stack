/**
 * Whether a test takes what the real model asks for from the settings of
 * whoever runs it: a key, or a client that finds its key by itself. What it
 * says of the answers may be an eval, under no name that says so. For the
 * languages that are not parsed. Read with text patterns. Pure.
 */
import { AI_RULES } from '../stack/ai-rules';
import { endpointIn } from './detect-signals';
import type { Unit } from './language-links';
import { textsAround } from './language-ways';
import { STAND_IN_NAME } from './walk';

/** The name of a setting that holds a key: `OPENAI_API_KEY`, `OpenAI:ApiKey` */
const KEY = /^[\w.:-]*(?:key|token)$/i;
/** `os.Getenv("`, `ENV["`, `config["`, `EnabledIfEnvironmentVariable(named = "`,
 * and for a constant `os.Getenv(` or `getenv(self::`. */
const READS =
  /[\w$.:@]*(?:env|config|secret)[\w.:!?()"']*[([]\s*(?:\w+\s*=\s*)?(?:["'@]|\w+(?:::|\.))?$/i;
const WRITES = /set|put|with|stub|delete|remove/i;
/** `const KEY: &str = "`, `@key "` */
const CONSTANT = /(\w+)\s*(?::[^=\n]{1,40})?=\s*["']$|@(\w+)\s+["']$/;
/** `ENV["KEY"] = "test"`, another key where there is none (`?: "test"`), or
 * what a stand-in says: `every { System.getenv("KEY") } returns "test"`. */
const HAS_OWN =
  /^["']?[\s)\]}]*(?:(?:\|\|)?=(?![=>~])|(?:,|=>|\?\?|\?:|\|\||\{|\.unwrap_or\w*\((?:\|\w*\|)?)\s*["']|\.?(?:then|will|and_)?returns?\b)/i;
/** `openai.NewClient()`, `OpenAIOkHttpClient.fromEnv()`, `Client::new()` */
const CLIENT =
  /\b\w{0,60}(?:Client|OpenAI|Anthropic|Gemini)\w{0,60}(?:(?:::|\.)new)?\(\s*\)|\bfrom_?env\w{0,60}\(\s*\)|\bClient\.new\b(?!\s*\()/i;
/** Another address: that of a server of the test. */
const ELSEWHERE = /ur[li]|server|double|\ballow\(|vcr|cassette/i;
/** A test that answers a request by itself: `&http.Response{…}`,
 * `fn conn -> Req.Test.json(conn, …)`. */
const ANSWERS = /\bhttp\.Response\{|\bfn\s+\w*conn\b/;
/** Whether a file may put something in the place of the real model. One that
 * names its address says what is answered there. */
export const mayReplace = ({ lexed: { uncommented: text, strings } }: Unit) =>
  STAND_IN_NAME.test(text) ||
  ELSEWHERE.test(text) ||
  ANSWERS.test(text) ||
  strings.some((s) => endpointIn(s.text));
/** Whether code is written for the library of a model. */
export const usesLibrary = (language: string, text: string) =>
  AI_RULES.some((r) => r.language === language && r.imports.test(text));

interface Test {
  /** The test, then what stands beside it. */
  units: readonly Unit[];
  /** The whole file of one: in Rust its imports may stand above the tests. */
  textOf: (unit: Unit) => string;
  /** Whether it hands the product an object of its own. */
  handsOwn: () => boolean;
}
/** Where a file takes a key or a client from its settings. */
function placesIn(unit: Unit, { textOf, handsOwn }: Omit<Test, 'units'>) {
  const { language, lexed } = unit;
  const { uncommented: text, strings } = lexed;
  const before = (at: number) => text.slice(Math.max(0, at - 90), at);
  const isRead = (at: number, end: number) => {
    const reads = READS.exec(before(at));
    return (
      !!reads &&
      !WRITES.test(reads[0]) &&
      !HAS_OWN.test(text.slice(end, end + 90))
    );
  };
  const keys = strings.filter((s) => KEY.test(s.text));
  const places = keys.filter((s) => isRead(s.at, s.end)).map((s) => s.at);
  // `const KEY = "OPENAI_API_KEY"`, then `os.Getenv(KEY)`
  const constants = new Set(
    keys.flatMap(({ at }) => CONSTANT.exec(before(at))?.slice(1) ?? [])
  );
  for (const { 0: name, index } of text.matchAll(/\w+/g))
    if (constants.has(name) && isRead(index, index + name.length))
      places.push(index);
  const client = CLIENT.exec(text);
  const isReal = () =>
    usesLibrary(language, textOf(unit)) && !mayReplace(unit) && !handsOwn();
  return client && isReal() ? [...places, client.index] : places;
}

export function asksRealModel({ units, ...test }: Test): boolean {
  const [unit, ...near] = units;
  return (
    placesIn(unit, test).length > 0 ||
    // `realClient(t)`, `class AskerIT extends LiveTest`
    near.some((helper) => {
      const named = new Set(helper.names.filter((n) => unit.words.has(n)));
      const around = textsAround({ ...helper, code: helper.lexed.code });
      return placesIn(helper, test).some((at) => {
        const { near: own, own: fn, within } = around(at) ?? { within: [] };
        const said = [own, fn, ...within].join(' ').match(/[\p{L}\p{N}_]+/gu);
        return !!said?.some((word) => named.has(word));
      });
    })
  );
}
