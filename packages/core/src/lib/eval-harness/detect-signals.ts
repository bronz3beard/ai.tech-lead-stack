/**
 * Signals that hold in every language: a provider's host at the start of a
 * string or in bare code (`curl https://…`), and an agent CLI with a prompt
 * argument. A key name or a model id alone is not a touchpoint: settings and
 * setup code name them without calling a model.
 */
import path from 'node:path';

import ts from 'typescript';

import { AGENT_CLIS, PROMPT_ARGS, STARTS } from './agent-clis';
import { namedCommands } from './agent-names';
import type { Candidate } from './classify-provider';

import type { Touchpoint } from './inventory-schema';
import { lex, type Lexed } from './lex';
import {
  bracketsAround,
  isBare,
  isListed,
  isOnlyNamed,
  useIn,
} from './named-hosts';

export type Signal = Pick<
  Touchpoint,
  'id' | 'file' | 'line' | 'callee' | 'class' | 'provider'
> & {
  /** Where the host is written, when no path of a call follows it: a client may
   * get this address. */
  address?: number;
};

const cloud = (name: Candidate['name']): Candidate => ({
  name,
  locality: 'cloud',
});
const HOSTS: readonly [string, Candidate][] = [
  ['api\\.openai\\.com', cloud('openai')],
  ['api\\.anthropic\\.com', cloud('anthropic')],
  ['generativelanguage\\.googleapis\\.com', cloud('google')],
  ['[\\w.{}$-]{1,80}\\.openai\\.azure\\.com', cloud('openai')],
  ['bedrock-runtime[\\w.{}$-]{0,80}\\.amazonaws\\.com', cloud('unknown')],
  [
    '(?:localhost|127\\.0\\.0\\.1):11434',
    { name: 'ollama', locality: 'local' },
  ],
];
/** Paths on those hosts that list or manage models and run none. A URL that
 * ends in `models/` goes on with a model id (Gemini). */
export const NOT_INFERENCE =
  /\/(?:models|api\/(?:tags|version|pull|show|ps))(?:$|[?\s"'`])/;
/** Only Gemini runs a model under `models/<id>`; here that reads its details. */
const MODEL_LOOKUP =
  /^(?:https?:\/\/)?api\.(?:openai|anthropic)\.com\/v1\/models\//;

/** What follows the host of a page, such as `/docs`: a path that starts like
 * none of those the hosts above answer on. */
const PAGE =
  /^(?::\d+)?\/(?=\w)(?!v\d|(?:api|openai|model|chat|completions|responses|embeddings|messages)(?:$|[/?]))/;

/** The provider whose host starts `text`, unless its path runs no model or
 * other words follow, as in a message. */
export function endpointIn(
  text: string
): (Candidate & { host: string }) | null {
  for (const [host, provider] of HOSTS) {
    const m = new RegExp(`^(?:https?://)?(${host})(?![\\w.-])`).exec(text);
    if (!m) continue;
    const url = /^[^\s"'`]*/.exec(text)![0];
    return NOT_INFERENCE.test(url) ||
      MODEL_LOOKUP.test(url) ||
      PAGE.test(url.slice(m[0].length)) ||
      /\s/.test(text.trim())
      ? null
      : { ...provider, host: m[1] };
  }
  return null;
}

const BARE_HOST = new RegExp(
  `(?<![\\w./-])(?:https?://)?(?:${HOSTS.map(([h]) => h).join('|')})[^\\s"'\`]*`,
  'g'
);
/** A path that runs a model: the URL is a call, not a client's address. */
export const INFERENCE =
  /api\/(?:chat|generate|embed)|\/(?:messages|completions|responses|embeddings|interactions|invoke|converse)|:\w*generateContent|\/models\//i;
const SHELL = new Set(['.sh', '.bash', '.zsh']);
const SHELL_CLI = new RegExp(
  `(?:^|[;&|(])[ \\t]*(${Object.keys(AGENT_CLIS).join('|')})[ \\t]+(?:[^\\n;&|]{0,200}[ \\t])?(?:${[...PROMPT_ARGS].join('|')})(?=[ \\t\\n]|$)`,
  'gm'
);

/** Numbers touchpoints of one kind within a file. */
export function numbered(file: string) {
  const n = new Map<string, number>();
  return (kind: string) => {
    n.set(kind, (n.get(kind) ?? 0) + 1);
    return `${file}#${kind}:${n.get(kind)}`;
  };
}

/** `end`: where the string of the text ends, when it is one. */
type Found = { at: number; text: string; end?: number };

/** A path to call on such a host, or its first part (`'v1'`). */
const isPath = (text: string) => INFERENCE.test(text) || /^v\d\w*$/.test(text);

/** The names a client's address goes by, then what comes before its value. */
const ADDRESS = '(?:base_?ur[il]|uri_base|api_base)';
const VALUE = '\\s{0,80}(?:=>?|:|\\()\\s{0,80}';
/** .NET's form; matched with its case, as `endpoint` is a common name. */
const ENDPOINT = '\\bEndpoint\\s{0,80}=\\s{0,80}new\\s{1,80}Uri\\(\\s{0,80}';
const either = (address: string, endpoint: string) => {
  const forms = [new RegExp(address, 'i'), new RegExp(endpoint)];
  return (code: string) => forms.some((form) => form.test(code));
};
/** The code names a client's address. */
export const setsAddress = either(ADDRESS, '\\bEndpoint\\s*=');
/** It sets one to something other than a string, `None` or `null`. */
export const setsUnreadAddress = either(
  `${ADDRESS}${VALUE}(?!["'\`\\s=>]|None\\b|nil\\b|null\\b)`,
  `${ENDPOINT}(?!["\\s])`
);
/** The code ends where the string of an address opens. */
const opensAddress = either(`${ADDRESS}${VALUE}["'\`]$`, `${ENDPOINT}"$`);
const isAddressAt = (code: string, at: number) =>
  opensAddress(code.slice(Math.max(0, at - 300), at));
/** Longest argument list read back to the client's name. */
const MAX_ARGUMENTS = 2_000;

/** The names of the calls whose arguments hold `at`, innermost first. */
function enclosingCalls(code: string, at: number): string[] {
  const names: string[] = [];
  let depth = 0;
  for (let i = at - 1; i >= Math.max(0, at - MAX_ARGUMENTS); i--) {
    if (code[i] === ')') depth++;
    else if (code[i] === '(' && depth > 0) depth--;
    else if (code[i] === '(')
      names.push(/[\w.:]*$/.exec(code.slice(Math.max(0, i - 80), i))![0]);
  }
  return names;
}

/** A client's address. `inCall`: written as an argument, not in a variable.
 * `own`: written in its own provider's client, so no other client uses it. */
export type ClientHost = Candidate & { inCall: boolean; own: boolean };

function clientHost({
  code,
  at,
  provider: { name, locality },
}: {
  code: string;
  at: number;
  provider: Candidate;
}): ClientHost {
  const calls = isAddressAt(code, at) ? enclosingCalls(code, at) : [];
  // `NewClient(option.WithBaseURL("…"))`: the client is one call further out.
  const client = calls.find((c) => !/base_?ur[il]$|api_base$|\bUri$/i.test(c));
  return {
    name,
    locality,
    inCall: calls.length > 0,
    own: client?.toLowerCase().includes(name) ?? false,
  };
}

function endpointSignals({
  file,
  found,
  lineFor,
}: {
  file: string;
  found: readonly Found[];
  lineFor: (at: number) => number;
}): Signal[] {
  const id = numbered(file);
  return found.flatMap(({ at, text }) => {
    const hit = endpointIn(text);
    if (!hit) return [];
    const { host, ...provider } = hit;
    return [
      {
        id: id('endpoint'),
        file,
        line: lineFor(at),
        callee: 'endpoint',
        class: /embed/i.test(text) ? 'embedding' : 'text-generation',
        provider: { ...provider, evidence: `signal: host ${host}` },
        ...(!INFERENCE.test(text) && { address: at }),
      } satisfies Signal,
    ];
  });
}

/** Items that follow each other with only `between` them. */
function joined<T extends { at: number; end: number }>({
  items,
  code,
  between,
}: {
  items: readonly T[];
  code: string;
  between: RegExp;
}): T[][] {
  const runs: T[][] = [];
  for (const item of items) {
    const last = runs.at(-1);
    if (last && between.test(code.slice(last.at(-1)!.end, item.at)))
      last.push(item);
    else runs.push([item]);
  }
  return runs;
}

/** The agent commands in the lists of strings of a file. Not one that asks its
 * agent nothing, in a list with other commands, in a file that starts nothing:
 * `[["ollama", "run"], ["docker", "run"]]`. */
function listedCommands({ code, strings }: Lexed): Lexed['strings'] {
  const commands = joined({
    items: strings,
    code,
    between: /^["'`]\s*,\s*["'`]$/,
  }).map((words) => ({
    at: words[0].at,
    end: words.at(-1)!.end,
    first: words[0],
    asks:
      Object.hasOwn(AGENT_CLIS, words[0].text) &&
      words.slice(1).some((s) => PROMPT_ARGS.has(s.text)),
    isOpen: PROMPT_ARGS.has(words.at(-1)!.text),
  }));
  const startsNothing = !STARTS.test(code);
  return joined({
    items: commands,
    code,
    between: /^["'`]\s*[\])}]\s*,\s*[[({]\s*["'`]$/,
  }).flatMap((list) => {
    const isMixed = startsNothing && list.some((c) => !c.asks);
    return list
      .filter((c) => c.asks && !(isMixed && c.isOpen))
      .map((c) => c.first);
  });
}

/** `unread`: names in the place of an agent that the file does not tell. */
function cliSignals(
  file: string,
  lexed: Lexed
): { signals: Signal[]; unread: string[] } {
  const id = numbered(file);
  const signal = (cli: string, at: number): Signal => ({
    id: id(`agent-cli:${cli}`),
    file,
    line: lexed.lineAt(at),
    callee: cli,
    class: 'agent-cli',
    provider: { ...AGENT_CLIS[cli], evidence: `signal: ${cli} command` },
  });
  if (SHELL.has(path.posix.extname(file).toLowerCase()))
    return {
      signals: [...lexed.code.matchAll(SHELL_CLI)].map((m) =>
        signal(m[1], m.index + m[0].indexOf(m[1]))
      ),
      unread: [],
    };
  const named = namedCommands(lexed);
  const signals = [...listedCommands(lexed), ...named.found]
    .sort((a, b) => a.at - b.at)
    .map((s) => signal(s.text, s.at));
  return { signals, unread: signals.length ? [] : named.unread };
}

/** The signals of a file that is not parsed. When the file has SDK calls
 * (`sdk`: their providers), a bare address, local or of one of those
 * providers, is a client's setting; those are returned apart, so they are not
 * counted twice. */
export function detectSignals({
  file,
  text,
  lexed = lex({ file, text }),
  sdk = [],
}: {
  file: string;
  text: string;
  lexed?: Lexed;
  sdk?: readonly string[];
}): { signals: Signal[]; clientHosts: ClientHost[]; unreadStarts: string[] } {
  const { code, strings } = lexed;
  const hosts: Found[] = [
    ...strings,
    ...[...code.matchAll(BARE_HOST)].map((m) => ({ at: m.index, text: m[0] })),
  ]
    .filter((f) => endpointIn(f.text))
    .sort((a, b) => a.at - b.at);
  const brackets = bracketsAround(code, hosts);
  const hasPath = strings.some((s) => isPath(s.text));
  const all = hosts.filter(({ at, end, text }) => {
    if (end === undefined) return true;
    const use = useIn({ code, at, end, bracket: brackets.get(at)! });
    return !use.isOnlyNamed && (hasPath || !use.isListed || !isBare(text));
  });
  const isSetting = ({ at, text }: Found) => {
    const hit = endpointIn(text);
    return (
      sdk.length > 0 &&
      !INFERENCE.test(text) &&
      (hit?.locality === 'local' ||
        sdk.includes(hit?.name ?? '') ||
        isAddressAt(lexed.code, at))
    );
  };
  const cli = cliSignals(file, lexed);
  return {
    unreadStarts: cli.unread,
    signals: [
      ...endpointSignals({
        file,
        found: all.filter((f) => !isSetting(f)),
        lineFor: (at) => lexed.lineAt(at),
      }),
      ...cli.signals,
    ],
    clientHosts: all.filter(isSetting).flatMap(({ at, text }) => {
      const hit = endpointIn(text);
      if (!hit) return [];
      const { name, locality } = hit;
      const provider = { name, locality };
      return [clientHost({ code: lexed.code, at, provider })];
    }),
  };
}

/** Hosts in a parsed file, from its syntax tree. With `known` (the full parse
 * found a model client or call here) only a host passed straight to a call
 * counts; the rest are that client's settings. */
export function detectParsedSignals({
  sf,
  known,
}: {
  sf: ts.SourceFile;
  known: boolean;
}): Signal[] {
  const found: Found[] = [];
  /** Hosts in a plain list, until the file is known to have a path. */
  const listed: Found[] = [];
  let hasPath = false;
  const visit = (node: ts.Node): void => {
    // `https://${region}.host/…` keeps its shape: each `${…}` becomes `{}`.
    const text = ts.isTemplateExpression(node)
      ? node.head.text +
        node.templateSpans.map((s) => `{}${s.literal.text}`).join('')
      : ts.isStringLiteralLike(node)
        ? node.text
        : null;
    // The full parse owns `/api/embeddings` (detect-other).
    if (text !== null && !text.includes('/api/embeddings')) {
      const direct =
        ts.isCallExpression(node.parent) && node.parent.arguments[0] === node;
      hasPath ||= isPath(text);
      if ((direct || !known) && !isOnlyNamed(node))
        (isListed(node) && isBare(text) ? listed : found).push({
          at: node.getStart(sf),
          text,
        });
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return endpointSignals({
    file: sf.fileName,
    found: hasPath ? [...found, ...listed].sort((a, b) => a.at - b.at) : found,
    lineFor: (at) => sf.getLineAndCharacterOfPosition(at).line + 1,
  });
}
