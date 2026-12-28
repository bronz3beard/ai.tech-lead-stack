/**
 * SDK calls in the languages that are not parsed, from the rules in
 * `stack/ai-rules.ts`: a rule applies when the file imports its package, and
 * its call forms are matched in code only (comments and strings blanked).
 */
import path from 'node:path';

import { AI_RULES, type AiRule } from '../stack/ai-rules';
import { LANGUAGES } from '../stack/stack';
import { sortCandidates } from './classify-provider';
import {
  type ClientHost,
  detectSignals,
  numbered,
  setsAddress,
  setsUnreadAddress,
  type Signal,
} from './detect-signals';
import type { Provider } from './inventory-schema';
import { lex, type Lexed, lowerBound } from './lex';

/** `.chat().create*(` as a pattern: gaps allowed, `*` ends a name. */
const pattern = (form: string) =>
  (/^\w/.test(form) ? '(?<![\\w.])' : '') +
  (form.match(/->|\w+|[^\w\s]/g) ?? [])
    .map((t) => (t === '*' ? '\\w*' : t.replace(/[^\w]/g, '\\$&')))
    .join('\\s*')
    .replaceAll('\\s*\\w*', '\\w*');

interface Compiled extends AiRule {
  forms: { callee: string; regex: RegExp }[];
}
const COMPILED: readonly Compiled[] = AI_RULES.map((rule) => ({
  ...rule,
  forms: rule.calls.map((form) => ({
    callee: form
      .replace(/^(?:\.|->)|\(\)|\*?\($/g, '')
      .replaceAll('->', '.')
      .replace(/^OpenAI::/, ''),
    regex: new RegExp(pattern(form), 'g'),
  })),
}));

/** `from ollama import chat as ask` → `ask`, for the rule's named functions. */
function namedForms(rule: AiRule, uncommented: string): Compiled['forms'] {
  const names = rule.named ?? [];
  const from = new RegExp(
    `from[ \\t]+${rule.package}[ \\t]+import[ \\t]+(\\([^)]*\\)|[^\\n]+)`,
    'g'
  );
  return [...uncommented.matchAll(from)].flatMap((m) =>
    m[1]
      .replace(/[()]/g, '')
      .split(',')
      .flatMap((part) => {
        const [name, , alias] = part.trim().split(/\s+/);
        if (!names.includes(name)) return [];
        const regex = new RegExp(
          `(?<![\\w.])(?<!\\bdef )${alias ?? name}\\s*\\(`,
          'g'
        );
        return [{ callee: name, regex }];
      })
  );
}

const MODEL_ID =
  /^(?:gpt-|chatgpt-|o\d|claude-|gemini-|text-embedding-|llama|qwen|gemma|mistral|phi\d|deepseek|nomic-)[\w.:/-]*$/;

/** Longest argument list read for a model id. */
const MAX_ARGUMENTS = 5_000;

/** The one model id written between the call's parentheses, else null. */
function modelIdIn({
  lexed: { code, strings },
  starts,
  open,
}: {
  lexed: Lexed;
  /** Where each string starts. */
  starts: readonly number[];
  open: number;
}): string | null {
  let depth = 0;
  let end = open;
  for (; end < Math.min(code.length, open + MAX_ARGUMENTS); end++) {
    if (code[end] === '(') depth++;
    if (code[end] === ')' && --depth === 0) break;
  }
  const ids = strings
    .slice(lowerBound(starts, open), lowerBound(starts, end))
    .filter((s) => MODEL_ID.test(s.text))
    .map((s) => s.text);
  return ids.length === 1 ? ids[0] : null;
}

const ruleName = (r: { language?: string; package: string }) =>
  `rule: ${r.language}/${r.package}`;

/** The provider of a call: its rules', unless the file points the client at
 * another address or two rules claim the same call. */
function providerOf({
  rules,
  clientHosts,
  unreadAddress,
}: {
  rules: readonly AiRule[];
  clientHosts: readonly ClientHost[];
  /** The file sets an address that cannot be read. */
  unreadAddress: boolean;
}): Provider {
  const evidence = rules.map(ruleName).join(', ');
  const own = rules.map((r) => ({ name: r.provider, locality: r.locality }));
  const hosts = clientHosts.filter(
    (h) => !h.own || rules.some((r) => r.provider === h.name)
  );
  const candidates = sortCandidates([
    ...own,
    ...hosts.map(({ name, locality }) => ({ name, locality })),
  ]);
  if (candidates.length > 1)
    return { name: 'unknown', locality: 'dynamic', candidates, evidence };
  const [only] = candidates;
  if (only.locality === 'cloud' && unreadAddress)
    return {
      name: only.name === 'openai' ? 'openai-compatible' : only.name,
      locality: 'unknown',
      evidence,
    };
  return { ...only, evidence };
}

export type RuleTouchpoint = Signal & { modelId: string | null };

const languageOf = (file: string) =>
  LANGUAGES.find((l) => l.extensions.includes(path.posix.extname(file)))?.id;

interface Unparsed {
  touchpoints: RuleTouchpoint[];
  unmatched: string[];
  unreadStarts?: string[];
}

/** Everything found in one file that is not parsed; `unmatched` names the AI
 * packages it imports whose call forms are not there, `unreadStarts` what may
 * start an agent, when there is any. */
export function detectUnparsed({
  file,
  text,
  lexed = lex({ file, text }),
}: {
  file: string;
  text: string;
  lexed?: Lexed;
}): Unparsed {
  const language = languageOf(file);
  const rules = COMPILED.filter(
    (r) => r.language === language && r.imports.test(lexed.uncommented)
  );
  /** Where a call opens its parenthesis → the rules that claim it. */
  const calls = new Map<number, { callee: string; rules: AiRule[] }>();
  for (const rule of rules)
    for (const { callee, regex } of [
      ...rule.forms,
      ...namedForms(rule, lexed.uncommented),
    ])
      for (const m of lexed.code.matchAll(regex)) {
        const open = m.index + m[0].length - 1;
        const seen = calls.get(open);
        if (!seen) calls.set(open, { callee, rules: [rule] });
        else if (!seen.rules.includes(rule)) seen.rules.push(rule);
      }
  const { signals, clientHosts, unreadStarts } = detectSignals({
    file,
    text,
    lexed,
    sdk: [...calls.values()].flatMap((c) => c.rules.map((r) => r.provider)),
  });
  /** Two packages may share an import (`require "openai"`), and one package
   * may have two rules. */
  const seen = (rule: AiRule) =>
    [...called].some(
      (r) =>
        r.package === rule.package || r.imports.source === rule.imports.source
    );
  /** `dev.langchain4j` beside `dev.langchain4j:langchain4j-ollama`, whose rule
   * says more. */
  const hasOwnRule = ({ package: name }: AiRule) =>
    rules.some((r) => r.package.startsWith(`${name}:`));
  const id = numbered(file);
  // A host held in a variable is what an unread `base_url=URL` points at.
  const unreadAddress = clientHosts.length
    ? setsUnreadAddress(lexed.code) && clientHosts.every((h) => h.inCall)
    : setsAddress(lexed.code);
  const called = new Set([...calls.values()].flatMap((c) => c.rules));
  // An Ollama client in the file owns a local address, unless a base URL is
  // set too: then the rules cannot tell whose it is.
  const ownedByOllama =
    !setsAddress(lexed.code) &&
    [...called].some((r) => r.provider === 'ollama');
  const starts = lexed.strings.map((s) => s.at);
  const found = [...calls]
    .sort(([a], [b]) => a - b)
    .map(([open, call]) => ({
      id: id(call.callee),
      file,
      line: lexed.lineAt(open),
      callee: call.callee,
      class: /embed/i.test(call.callee)
        ? ('embedding' as const)
        : ('text-generation' as const),
      provider: providerOf({
        rules: call.rules,
        clientHosts: ownedByOllama ? [] : clientHosts,
        unreadAddress,
      }),
      modelId: modelIdIn({ lexed, starts, open }),
    }));
  return {
    ...(unreadStarts.length ? { unreadStarts } : {}),
    touchpoints: [...found, ...signals.map((s) => ({ ...s, modelId: null }))],
    unmatched: [
      ...new Set(
        rules.filter((r) => !seen(r) && !hasOwnRule(r)).map((r) => r.package)
      ),
    ].sort(),
  };
}

/** The files whose calls may ask an address of `file`: they use the package that
 * `file` makes a client of and does not call, or they have an address that cannot
 * be read. No client is followed in these languages. */
export function mayAskAddress({
  file,
  asksItself,
  all,
}: {
  file: string;
  /** `file` has the path of a request: an address in it may be for that one. */
  asksItself: boolean;
  all: ReadonlyMap<string, Unparsed>;
}): string[] {
  const language = languageOf(file);
  const rules = (all.get(file)?.unmatched ?? []).map((p) =>
    ruleName({ language, package: p })
  );
  return [...all]
    .filter(([other, { touchpoints }]) =>
      touchpoints.some(
        ({ provider: { locality, evidence } }) =>
          evidence.split(', ').some((rule) => rules.includes(rule)) ||
          (!asksItself &&
            locality === 'unknown' &&
            languageOf(other) === language)
      )
    )
    .map(([other]) => other)
    .sort();
}
