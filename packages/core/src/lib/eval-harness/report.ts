/**
 * `report.md` from `graph.json` by a fixed template (plan E2i, §6.5): the
 * places by what they need, the first ten entries, the stack, the evals to add,
 * what could not be told, the recipes, a map by folder, every place with
 * its checks, the judges, and what the script could not see with the detector
 * limits. Pure and deterministic. Script-only output holds no model text: model
 * passes (E3) are merged later, inside `<!-- model:<touchpointId> -->` only.
 */
import { buildLines, buildSteps } from './build-steps';
import {
  type Entry,
  MAX_ENTRIES,
  entryView,
  evalsToAdd,
  folderOf,
  needOf,
  rankedEntries,
  unseenChecks,
  unseenEntries,
} from './gap-groups';
import { unknownInputs } from './graph-joins';
import type { GraphFile } from './graph-schema';
import { type ModelPass, passTargets } from './model-pass';
import {
  CHECKS,
  CLASSES,
  JUDGE_CHECKS,
  LOCALITIES,
  checkName,
  shortName,
} from './plain-names';
import { nameSpan, printable, withUnseen } from './printable';
import type { ProjectFiles } from './project-files';
import type { Gap } from './scoring';
import { type Coverage, COVERAGE_TEXT, manifestText } from '../stack/stack';

export const KINDS = [
  'computational-guide',
  'computational-sensor',
  'inferential-sensor',
  'human',
] as const;
type Kind = (typeof KINDS)[number];
const KIND_NAMES: Readonly<Record<Kind, string>> = {
  'computational-guide': 'Limits in code',
  'computational-sensor': 'Checks by code',
  'inferential-sensor': 'Checks by a model',
  human: 'Checks by a person',
};

/** Known misses and false positives, each pinned by a test (plan E1, E2c). */
export const DETECTOR_LIMITS: readonly [string, string, string][] = [
  [
    'SDK calls',
    'a wrapper that re-exports `generateText` under another name, or a package with its own (`ai-sdk-ollama`); a direct SDK client that cannot be traced (the file is named above); a method taken off a client by destructuring; `require` of those SDKs other than in a `const` at the top of a file, and dynamic `import()` (named above); calls of an AI package without rules, and agents, images and speech from `ai` (the file is named above); an AI package that is on no list; tools and an output cap in options the script cannot read',
    'a tool list passed in from elsewhere counts as given, even when it is empty at run time; an output written at the call counts, even when a spread after it replaces it',
  ],
  [
    'Provider',
    'factories created in another file and passed in, or built in an `if` block or by a helper (reported `dynamic`)',
    'a `baseURL` env name outside the fixed list (reported `unknown`, never `local`)',
  ],
  [
    'Raw HTTP',
    'in a parsed file that also builds a model client: a host held in a `const` and called elsewhere',
    'a non-model service on the same path',
  ],
  [
    'Agent CLI',
    'a command in one string (`exec("claude -p …")`), or with its name or arguments in a value that the code does not write out (a setting, what a file holds): the file is then named under "What I could not see" when it, or a file that it imports, writes the name of an agent; outside TypeScript and JavaScript that is so for each name that is not set to a text; in a shell script, more than 200 characters between the command and its prompt flag; in a file that starts nothing, a command that ends with its prompt flag in a list with other commands (`[["git", "diff"], ["claude", "-p"]]`), also when another file starts them; no miss, but slow: 8,000 command lists in one file take about 9 s',
    'output read through events, in another function or not at all gives `?`; a list by itself, a list of agent commands only, or a call, with such words, that runs nothing; one command for each call, also when it may start one of several agents',
  ],
  [
    'MCP tools',
    'a handler built at run time, a default export, and a map that is not written out in the same file give `?`, and so do arguments read after a check whose answer goes to a function (`assert(ok)`) or a loop condition',
    'another method or export with the same name may be read',
  ],
  [
    'Prompts',
    'prompt files outside the fixed globs',
    'a markdown file with `name` frontmatter that is not a prompt',
  ],
  [
    'Safeguards',
    'a limit around all options at once, in a callback, or in a caller more than three functions away; a retry more than three functions away from the call; `?` for retries or budgets under other names; for a call that something else may run again: the function around it calls itself, is given to a function that is not known to run it once, or is called again in a `catch` or a loop, or a name, an option or a decorator says `retry`, `backoff` or `attempts`; for a retry that runs once (`retries: 0`, `i < 1`), that a condition on the error or an option beside counts and delays (`shouldRetry`) may end, or whose function may keep the failure inside or end it (`AbortError`); for a repair option that is a flag, that gives nothing back or that is not read; for a cut by hand (`slice`, `substring`, `splice`, `Math.min`, a condition on the length), also of a small part beside the text (`id.slice(0, 8)`) (a condition on the length counts only as `if (doc.length > 8000) throw …` (or `return`) before the call, for a text that is sent as it is, with a number that is written in the code), for a function of a package that gets the text, for a listed count after the call, for a caller that limits other data or cuts this input by hand (`ask(doc.slice(0, MAX))`), for a function that gets the input when the code may stop by what it says (`if (!isShort(doc)) return`, `assertShort(doc)`), for the parts that a function made of it (`for (const part of split(doc))`), for a limit beside a raw value or a system text that is not written in the code, for a limited list that is changed or given to a function, for a limit in a function of the project, for a listed name of the project that does not surely cut (`truncate` that only trims, or whose limit is not given), and for a loop that need not run the call again (over data, or left at the first failure) or an answer or a stream that the retry does not wait for',
    'a listed name of a package that does not actually bound the input, or run its callback again; a length that is more than the model can read (`doc.length > 900000`)',
  ],
  [
    'Answer checks',
    'a check inside a function of a package whose name says that it saves, sends or shows (`db.save(data)`); `?` for a `.parse` whose schema is not traced to zod or valibot (ajv, yup and joi, a schema from a `require` other than in a `const` at the top of a file, a parameter without a type), for a schema that may take anything (`z.any()`, `jsonSchema(…)` without `validate`), for one whose `validate` never says no (`success: true` on every way), for a `json_schema` format of OpenAI without `strict: true` (also where an address leads to a server that keeps to the schema without it), for a check by hand (`Array.isArray`, `instanceof`, `isValid(data)`, `vector.length !== 1536`), for an answer given to another function of a package, for a function of the project between the answer and its check, for a raw answer that is also saved, returned or given to a function, for a failed check that is only logged, for a raw answer used after a check that runs only when there is one (`if (data) S.parse(data)`), and for an answer kept in a property',
    'a field that the schema does not name, read from the raw answer after the check; a schema that says little (`z.object({})`, `z.array(z.any())`)',
  ],
  [
    'Context size',
    'prompts, agent commands and MCP tools are not checked: their call options are not read; an embedding made with `fetch` gives `?`',
    'none: the check is not required there',
  ],
  [
    'Small-model class',
    'small models outside the fixed patterns, a model that is passed in without a default or held in a `let`, a setting without a default in the code, and a model that a method of another object gives (`models.get("fast")`) or a file that is no code names: the checks for small models are then not asked for; `?` where the name of a small model is written but is not known to be the id that is used: given to a function of the project or given back by it, given to a package that no `package.json` lists, in a condition, as the default of a parameter, or behind a setting (`MODEL ?? "gpt-4o-mini"`); `?` too for a model at an address that the code does not tell (`createOllama({ baseURL: settings.url })`), unless only its maker runs it (`gpt-5`), and so for a client that comes in as a parameter (`client: OpenAI`)',
    'a large model whose id contains a listed word; a key that a package of another repository takes, read as the id',
  ],
  [
    'Stack discovery',
    'extensions outside the fixed lists (for example `.ipynb`), and scripts with no extension: neither read nor named',
    'a file sharing a listed extension with another language (for example a `.fs` shader)',
  ],
  [
    'Provider hosts',
    'other providers’ hosts; a host built from parts or read from settings at run time; in a file with SDK calls, a raw call to a bare address that is local, of the same provider or held in a base-URL name (taken as the client’s address); a host without a path in a plain list, or under a path that starts like none of its own (`/docs`), in a file that has no path to call: taken for a list of hosts or a page; `?` for an address that goes to code that is not followed, when a listed call may get it there',
    'a host in a setting, or alone in a message, that no code calls; outside TypeScript and JavaScript also one in a list that a call makes (`Set.of("api.openai.com")`) or that a function is asked about (`host.endswith("api.openai.com")`)',
  ],
  [
    'SDK rules',
    'calls of an AI package without rules (the file is named above); an AI package that is on no list; an SDK imported only in another file (a client passed in, a C# global `using`); an SDK that no file imports and that only a manifest with another name lists (`requirements/prod.txt`, `Directory.Packages.props`, `libs.versions.toml`); a Ruby or Elixir call without parentheses',
    'another object’s method with the same name in a file that imports the SDK; in Elixir, a module `OpenAI` of the project that is in another file',
  ],
  [
    'Comment and string skipping',
    'code inside an interpolated string; code between a `/*` in a string that spans lines and the next `*/`',
    'a call or host written inside a heredoc, or a string that spans lines without a multi-line delimiter',
  ],
  [
    'Tests in other languages',
    'application code under a `test`, `tests` or `spec` folder',
    'tests inside a source file (Rust `#[cfg(test)]`) or named another way',
  ],
  [
    'Checks in other languages',
    'a test that reaches the running program only through a file whose name and code do not show that it is for tests (the missing gate shows as absent); `make`, `rake` and other test tools, a container, a mark or a setting that may leave the test out, a condition or a way out before the call, a test that gives only an empty value with which the code may end before the call, or only written texts that are too short, too long or have too few words for it, a mark for a newer system (`@available`) in an Xcode project without `Package.swift`, and a nested project that the outer one does not list give `?`, and so does a test that comes to the call only through a function that is handed to a library (`mux.HandleFunc("/ask", s.Handle)`), a shared example of RSpec in a file of its own, a method on a value of an interface or of a type that the code does not say, an object from a container, or a method that a class gets from the one above it',
    'a setting that leaves tests out from outside the repository (a Maven parent or a Gradle plugin from a registry); a test that gives only a text too short to come to the call, when the limit comes from settings, a constructor, a field or the test itself (`reply("Hello", 100)`), when the length is joined by "and" with something that the code does not decide (`!force && len(text) < 100`), when it is asked for each line in a loop or inside `takeIf { … }?.let`, `also { … }`, `then(fn …)`, a Dart pattern `String(length: < 10)` or a `match` over a pair, or when the text comes from `@CsvSource`, a data provider, `%w[…]`, a module attribute or a field of the test; a function of a library that ends a test before the call without a failure and whose name does not say so (in Go only one that hands something back and gets no name of a setting: `db := pgtest.New(t)`)',
  ],
  [
    'Evals in other languages',
    'an eval without an eval word or a known eval tool in its path, code or settings (the missing eval shows as absent); one that only `evaluation`, `evaluate` or `evaluator` in its path, or the name of a tool in its code, shows to be one gives `?`, and so does one that asks for the call in a way that is not followed, as for tests; a test that asks the real model (it reads a key, takes its client from the settings of whoever runs it or hands the code no client at all) gives `?` with its name; in Python an answer that goes only to a call of a library whose name does not say that it judges gives `?`; in Scala only words and comparisons show that an eval judges its answers; an eval that ends its program when an answer cannot be parsed and then only shows what it read gives `?`, and so does one that asks inside a form that is not followed (Kotlin `with(answer) { … }`, Java `supplyAsync(() -> ask())`, Java `toMap` and Kotlin `associate` with the call inside, a text such as `$"{ask()}"`)',
    'a program of the product with `eval` or `evals` in its path that waits for no requests; an eval that a mark such as `@Disabled` or `t.Skip` switches off; a stand-in for the client that comes from a function with a variable text, a function handed over by its name (`Ask: canned`), a C# container (`AddSingleton<I, Canned>()`), or a loop or a table; an eval that only looks whether there is an answer, when it does so through a method of the object that holds the answer (`Result::isFilled`), a table of check functions or a pattern from another file, or when it only looks whether one part of the answer is empty (`answer.city == ""`)',
  ],
  [
    'Calls in other languages',
    'a size limit, a check of the answer or a second try that the code around the call does not name: one for a whole web server, in a base class or in a database model (`ticket.body` of a value without a type), and one in a caller that is a template, a notebook, code in another language or a file named as an eval (the missing control shows as absent); a type, a helper or a mark (`@guarded`) from another file gives `?`, and so do right forms that are not known: a call or an answer in one branch that is checked after it, a field with a default that is tested later, `json_schema` without `strict: true` and without a check in the code, `for … else: raise`, a handler written as a lambda, an answer that goes to a function of another file (second try), and a prompt that is set outside the function or cut by a width such as `%.500s` (limit)',
    'a size limit that is larger than what the model can read',
  ],
  [
    'Keys and model ids',
    'code that names a provider key or model id and reaches the model some other way',
    'none: neither is a place by itself',
  ],
  [
    'Prompt checks elsewhere',
    'a check in another language that names neither the prompt’s file nor its folder, and lists files outside the fixed ways (a shell `find`, a library); a folder built from parts in a variable; shell code in a workflow step; a script whose program is built or downloaded into a folder other than `dist`, `build`, `out` and the like (the script counts as not there); `?` for an eval that names only the folder, and for a `.sh` file behind a program that may not run it (`docker`, `ssh`)',
    'a string, program or test that names the folder for another reason gives `?`; a common file name used elsewhere, or a script that runs in a package, can tick',
  ],
  [
    'Tests and evals',
    'an eval in TypeScript or JavaScript without a word for evals in the name of its file, its folder or its script, when it hands its answers to a package that is not known as a judge or asks what it is given (`npm run smoke`): the missing eval shows as absent; an eval in TypeScript, JavaScript or Python that checks only a yes or no under a general name (`answer.result`) gives `?`, because that name is taken for the whole answer',
    'a way out in the code of the app before the call on a condition that the scan cannot read (`if (await isOff()) return`), when the test only says what both ways give; an eval that only prints its answers after a look at their length, and so never fails; an eval in TypeScript, JavaScript or Python that only looks whether there is an answer, when it does so in a way that is not known: a text schema of a library other than zod and pydantic, the words of a rarer assertion library, an answer that a class keeps in `this`, in a map, under a computed key or in a `namedtuple`, a scorer that is a class (in Python one that works in another method than `__call__`), a scorer of `weave`, and scorers that are taken from a list in a loop',
  ],
  [
    'Judges',
    'a judge whose script key has neither `eval` nor `audit`; a model chosen at run time without a `chosenAtRun` record; a judge in a file that the app imports too, or that has the name of a file the app imports by a path alias without `paths` in a `tsconfig.json` beside a `package.json`',
    'a `chosenAtRun` record whose judge now runs on another model: the script cannot see which one ran',
  ],
  [
    'CI gate',
    'CI other than GitHub Actions is named, not read: a CI file or step that is not read gives `?` for every parsed file and prompt; a step that may run the test but need not (a condition, a lost failure, another path or flag, `make test`, `nx test`) gives `?` for that file; a runner outside the fixed list whose command and script say nothing of tests (`npm run ci` with `uvu`), and a test that starts the code through a package script, a bundle with another name (`dist/index.js`) or, outside the test, an alias import without `paths` in a `tsconfig.json` beside a `package.json` show as absent; a trigger only for a base branch other than `main`, `master`, `develop`, `dev` or `trunk` gives `?`',
    'what the settings of a runner start (`globalSetup`, a plugin) is not read: it may leave the test out; `**` without quotes, which many shells read as one folder; a `branches` filter with `main`, `master`, `develop`, `dev` or `trunk` counts for every pull request; another file with the name of a bundle or of such an alias import gives `?`',
  ],
  [
    'Python tests and CI',
    'a test that starts the code in another process without naming its module or file, or through an installed package that loads it (the missing gate shows as absent); a step or an option outside the fixed lists (`pytest --lf`, `tox`, `manage.py test --tag`), `PYTEST_ADDOPTS` in a workflow, an import by name, a module found in two places, a Django address from `url(…)` or from a router of Django REST framework, a `TEST_RUNNER` in the settings of Django, `manage.py` in a folder that is no package, or a test class that neither names a `TestCase` in its first line nor begins with `Test` gives `?`',
    'a way out before the call that hangs on something other than an empty value, the length of a written text, a setting, a refused request or an early error; a function of a library that skips the test and whose name does not say so (`kit.setup()`); a method of the same name on an object whose class is not written; `python_functions` or `python_classes` in the settings, which may leave a test out',
  ],
  [
    'Damage a wrong answer can do',
    'one level of importers, so an `index.ts` that re-exports hides the real caller; Python reads the call’s own file only',
    'an importer that acts, but not on the answer; a type imported without the word `type`',
  ],
  [
    'The same, in Python',
    'network or file libraries outside the fixed list (for example an SDK that writes); an `open` whose mode is held in a variable; effects in another file',
    'an import that is never used; an `open("a")` of another object in a file that imports `pathlib`',
  ],
];

const cell = (text: string) => text.replace(/\|/g, '\\|').replace(/\n/g, ' ');
const row = (cells: readonly string[]) => `| ${cells.map(cell).join(' | ')} |`;
const table = (head: readonly string[], rows: readonly string[][]) => [
  row(head),
  row(head.map(() => '---')),
  ...rows.map(row),
];
const num = (n: number) => String(Number(n.toFixed(2)));

/** A priority as a number, or `≥ n` with its unknown inputs when it is a lower
 * bound. */
export function priorityText(p: {
  priority: number;
  lowerBound: boolean;
  unknownInputs: readonly string[];
}): string {
  if (!p.lowerBound) return num(p.priority);
  const why = p.unknownInputs.join(', ');
  return `≥ ${num(p.priority)}${why ? ` (unknown: ${why})` : ''}`;
}

/** A link from the report, four folders below the repository, to `<file>:<line>`;
 * `label` is its text. */
function placeLink(place: string, label: string): string {
  const at = place.lastIndexOf(':');
  // `encodeURIComponent` keeps parentheses, which would end the link early.
  const url = place
    .slice(0, at)
    .split('/')
    .map(encodeURIComponent)
    .join('/')
    .replace(/[()]/g, (c) => (c === '(' ? '%28' : '%29'));
  return `[${nameSpan(label)}](../../../../${url}#L${place.slice(at + 1)})`;
}

/** An evidence item, `<file>:<line>` or `<name> <file>:<line>`, without the
 * folder when the file is right in it: any other path starts at the root. */
function inFolder(item: string, folder: string): string {
  const at = item.startsWith(`${folder}/`) ? 0 : item.indexOf(' ') + 1;
  const rest = item.slice(at + folder.length + 1);
  return item.startsWith(`${folder}/`, at) && !rest.includes('/')
    ? item.slice(0, at) + rest
    : item;
}

const NEEDS = { eval: 'Needs an eval', harness: 'Needs a harness check' };
const EFFORT = { S: 'small', M: 'medium', L: 'large' };

/** Three lines: what is needed and where, what was looked for, the fix. Two
 * spaces at the end keep each on a line of its own when it is rendered. */
function entryLines(entry: Entry, i: number, fix: string): string[] {
  const e = entryView(entry);
  const why = entry.gaps[0].whyNotDeterministic;
  const [place, ...others] = e.evidence.map((x) => inFolder(x, e.folder));
  const also = others.map((x) => `, ${nameSpan(x)}`).join('');
  const more = e.moreEvidence ? ` and ${e.moreEvidence} more` : '';
  return [
    `${i + 1}. **${NEEDS[needOf(e.requirement)]}**: ${checkName(e.requirement)} · ${CLASSES[e.class]} in ${nameSpan(e.folder)} · ${e.places} ${e.places === 1 ? 'place' : 'places'} · priority ${e.lowerBound ? '≥ ' : ''}${num(e.priority)} · ${EFFORT[e.effort]} effort  `,
    `   ${e.failureMode}${why ? ` ${why}` : ''} See ${placeLink(e.evidence[0], place)}${also}${more}.  `,
    `   Fix: ${fix}`,
  ];
}

type Place = GraphFile['touchpoints'][number];

/** How many places have a check that could not be told. */
const unseenPlaces = ({ touchpoints }: GraphFile) =>
  touchpoints.filter((t) => unseenChecks(t).length > 0).length;
const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;

const UNREAD_SHOWN = 3;
type Unread = GraphFile['unreadAi'];
/** The first files, each with what it uses, and how many more there are. */
function shownFiles(
  unread: Unread,
  what: (names: readonly string[]) => readonly string[]
) {
  const shown = unread
    .slice(0, UNREAD_SHOWN)
    .map(
      ({ file, names }) =>
        `${nameSpan(file)} (${what(names).map(nameSpan).join(', ')})`
    );
  const more = unread.length - shown.length;
  return `${shown.join(', ')}${more ? ` and ${more} more` : ''}`;
}
const filesOf = ({ unreadAi }: GraphFile) =>
  unreadAi.filter((u) => !u.isListed);
const manifestsOf = ({ unreadAi }: GraphFile) =>
  unreadAi.filter((u) => u.isListed);

/** The manifests name one package, and no more. */
const isOne = (manifests: Unread) =>
  manifests.length === 1 && manifests[0].names.length === 1;
/** The manifests with an AI package that no code is known to use. */
function onlyListed(manifests: Unread, noUse = 'no known use'): string {
  const { length } = manifests;
  const what = isOne(manifests) ? 'an AI package' : 'AI packages';
  return `${count(length, 'manifest')} ${length === 1 ? 'lists' : 'list'} ${what} with ${noUse}: ${shownFiles(manifests, (names) => names)}.`;
}

/** Short: the first screen has ten entries as well. */
function notChecked(graph: GraphFile): string {
  const { length } = filesOf(graph);
  const manifests = manifestsOf(graph);
  return [
    ...(length
      ? [
          `${count(length, 'file')} ${length === 1 ? 'uses' : 'use'} AI in a way that was [not checked](#what-i-could-not-see).`,
        ]
      : []),
    ...(manifests.length
      ? [onlyListed(manifests, '[no known use](#what-i-could-not-see)')]
      : []),
  ].join(' ');
}

/** The files whose use of AI no rule reads, and the manifests, when they are all
 * there is: how many, and the first of them. */
function onlyUnread(graph: GraphFile): string {
  const files = filesOf(graph);
  const manifests = manifestsOf(graph);
  if (!files.length)
    return `No place that uses AI was found, but ${onlyListed(manifests)} A call that uses ${isOne(manifests) ? 'it' : 'them'} was not checked. See [What I could not see](#what-i-could-not-see).`;
  const first = `${count(files.length, 'file')} ${files.length === 1 ? 'uses' : 'use'} AI in a way this script cannot read: ${shownFiles(files, ([name]) => [name])}. That use was not checked. See [What I could not see](#what-i-could-not-see). No other place that uses AI was found.`;
  return manifests.length ? `${first} ${onlyListed(manifests)}` : first;
}

/** How many places use AI, how many of them lack what, and what is not in
 * these numbers. */
function usageLine(graph: GraphFile): string {
  const { touchpoints, gaps } = graph;
  const lacking = (need: 'eval' | 'harness') =>
    new Set(
      gaps
        .filter((g) => needOf(g.requirement) === need)
        .map((g) => g.touchpointId)
    ).size;
  const needs = (n: number, what: string) =>
    `${n} ${n === 1 ? 'needs' : 'need'} ${what}`;
  const n = touchpoints.length;
  if (n === 0)
    return graph.unreadAi.length
      ? onlyUnread(graph)
      : 'No place that uses AI was found.';
  const groups = [lacking('eval'), lacking('harness'), unseenPlaces(graph)];
  const line = `AI is used in ${count(n, 'place')}: ${needs(groups[0], 'an eval')}, ${needs(groups[1], 'a harness check')}, and at ${groups[2]} a check could not be told.`;
  const counted =
    groups[0] + groups[1] + groups[2] > n
      ? `${line}\nOne place can be in more than one of these groups.`
      : line;
  // Two spaces at the end put the next line on a line of its own.
  return graph.unreadAi.length ? `${counted}  \n${notChecked(graph)}` : counted;
}

/** One row per folder and class: how many places, which checks they have, need,
 * and could not be told, each with its number of places. */
function usageRows(
  graph: GraphFile,
  kinds: ReadonlyMap<string, Kind>
): string[][] {
  const order = [...kinds.keys()];
  const rank = (id: string) =>
    order.includes(id) ? order.indexOf(id) : order.length;
  const counted = (ids: readonly string[]) =>
    [...new Set(ids)]
      .sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : 1))
      .map((id) => `${ids.filter((x) => x === id).length} × ${shortName(id)}`)
      .join(', ');
  const groups = new Map<string, Place[]>();
  for (const t of graph.touchpoints) {
    const key = `${folderOf(t.file)}\n${t.class}`;
    groups.set(key, [...(groups.get(key) ?? []), t]);
  }
  return [...groups]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([, places]) => {
      const [{ file, class: cls }] = places;
      const ids = new Set(places.map((t) => t.id));
      const lacks = graph.gaps
        .filter((g) => ids.has(g.touchpointId))
        .map((g) => g.requirement);
      const has = places.flatMap((t) => [
        ...t.present,
        ...t.requirements.lr7.filter((c) => c.met).map((c) => c.id),
      ]);
      const needs = (['harness', 'eval'] as const).flatMap((need) => {
        const own = lacks.filter((id) => needOf(id) === need);
        const name = need === 'eval' ? 'eval' : 'harness check';
        return own.length ? [`${name}: ${counted(own)}`] : [];
      });
      return [
        nameSpan(folderOf(file)),
        CLASSES[cls],
        String(places.length),
        counted(has) || '·',
        needs.join('; ') || '·',
        counted(places.flatMap(unseenChecks)) || '·',
      ];
    });
}

/** Why priorities are lower bounds, said once: the inputs that miss for every
 * place, and what to do about them. */
function lowerBoundLines({ sources }: GraphFile): string[] {
  const missing = sources
    .filter((s) => unknownInputs([s]).length > 0)
    .map((s) => `\`${s.command ?? s.id}\``)
    .join(', ');
  return [
    '',
    `≥ marks a priority that can only rise: a check that could not be told counts as there${missing ? `, and there are no findings from ${missing} yet` : ''}.`,
  ];
}

/** No gap at all: say where the checks are that could not be told, and that a
 * file which was not read may have one. */
function noGap(graph: GraphFile): string {
  const unseen = unseenPlaces(graph);
  const unread = graph.unreadAi.length;
  const files = filesOf(graph).length;
  if (files && !graph.touchpoints.length)
    return `Nothing was checked, so a missing eval or harness check in ${files === 1 ? 'this file' : `these ${files} files`} would not show here.`;
  if (unread && !graph.touchpoints.length)
    return `Nothing was checked, so a missing eval or harness check around what ${unread === 1 ? 'this manifest lists' : `these ${unread} manifests list`} would not show here.`;
  if (!unseen)
    return unread
      ? `No gap was found, but ${notChecked(graph)}`
      : 'No gap was found.';
  const where = [
    ...(unseenEntries(graph).length
      ? ['[Could not tell](#could-not-tell)']
      : []),
    ...(evalsToAdd(graph).unproven.length
      ? ['[Evals to add](#evals-to-add)']
      : []),
  ];
  return `No gap was found, but ${count(unseen, 'place')} ${unseen === 1 ? 'has' : 'have'} a check that could not be told. See ${where.join(' and ')}.${unread ? ` ${notChecked(graph)}` : ''}`;
}

/** Text from the user's code as inline code: the fence is longer than any run of
 * backticks in it. */
function codeSpan(text: string): string {
  const runs = (text.match(/`+/g) ?? []).map((run) => run.length);
  const fence = '`'.repeat(Math.max(0, ...runs) + 1);
  return runs.length ? `${fence} ${text} ${fence}` : `${fence}${text}${fence}`;
}

interface Passes {
  merged: readonly ModelPass[];
  refused: readonly string[];
  old: readonly string[];
}

/** The model's verdict on a gap, on one line. Only what is between the two
 * comments comes from the model. */
function checkLine(gap: Gap, { touchpointId, verdict, quote }: ModelPass) {
  const answer = `**${verdict}**${quote ? `, ${codeSpan(withUnseen(quote))}` : ''}`;
  const next =
    verdict === 'false'
      ? '. The check may be there already: look at this line before you build.'
      : '';
  return `   Model check of ${nameSpan(gap.evidence[0])}, advice only: the gap is <!-- model:${printable(touchpointId)} -->${answer}<!-- /model -->${next}`;
}

type Link = ReturnType<typeof buildSteps>['link'];

/** The first ten entries, with a count of what they leave out. */
function whatToBuild({
  graph,
  link,
  merged,
}: {
  graph: GraphFile;
  link: Link;
  merged: readonly ModelPass[];
}): string[] {
  const gaps = graph.gaps.length;
  if (!gaps) return [noGap(graph)];
  const all = rankedEntries(graph);
  const top = all.slice(0, MAX_ENTRIES);
  const gapsIn = (entries: readonly Entry[]) =>
    entries.reduce((n, e) => n + e.gaps.length, 0);
  const ranked = gapsIn(all);
  const targets = passTargets(graph);
  const evals = gaps - ranked;
  if (!ranked)
    return [
      `Nothing to rank: ${evals === 1 ? 'the only gap is an [eval' : `all ${evals} gaps are [evals`} to add](#evals-to-add).`,
    ];
  const what = `${ranked} ${evals ? 'ranked ' : ''}${ranked === 1 ? 'gap' : 'gaps'}`;
  const shown =
    top.length === all.length
      ? `${ranked === 1 ? '' : 'All '}${what}, in ${all.length} ${all.length === 1 ? 'entry' : 'entries'}.`
      : `The first ${top.length} of ${all.length} entries, with ${gapsIn(top)} of ${what}.`;
  const others = evals
    ? ` The other ${evals === 1 ? 'gap is an [eval' : `${evals} gaps are [evals`} to add](#evals-to-add).`
    : '';
  return [
    ...top.flatMap((e, i) => {
      const ids = new Set(e.gaps.map((g) => g.touchpointId));
      const places = graph.touchpoints.filter((t) => ids.has(t.id));
      const lines = entryLines(e, i, link(places, e.requirement));
      const target = targets.find(({ gap }) => e.gaps.includes(gap));
      const pass = merged.find((p) => p.touchpointId === target?.touchpointId);
      if (!target || !pass) return lines;
      return [
        ...lines.slice(0, -1),
        `${lines.at(-1)}  `,
        checkLine(target.gap, pass),
      ];
    }),
    '',
    `${shown}${others} [graph.json](graph.json) lists every gap.`,
    ...(top.some((e) => e.gaps[0].lowerBound) ? lowerBoundLines(graph) : []),
  ];
}

/** `<file>: <reason>`: only plain words are a reason, so that no name of the
 * scanned project becomes text of the report. */
const WITH_REASON = /^(.*?): ([a-z][a-z ,]*)$/;
function openCell(e: { evidence: string; moreEvidence: number }) {
  const [, file = e.evidence, reason] = WITH_REASON.exec(e.evidence) ?? [];
  const why = reason ? ` (${reason})` : '';
  return `${nameSpan(file)}${why}${e.moreEvidence ? ` and ${e.moreEvidence} more` : ''}`;
}

/** Every place that needs an eval and is not ranked, by file: first those with
 * none, then those where one may be there. */
function evalLines(graph: GraphFile, link: Link): string[] {
  const { missing, unproven } = evalsToAdd(graph);
  if (!missing.length && !unproven.length) return [];
  const cells = ({ place, requirements }: (typeof missing)[number]) => {
    const at = `${place.file}:${place.line}`;
    const build = requirements.map((id) => `${link([place], id)} (\`${id}\`)`);
    return [placeLink(at, at), CLASSES[place.class], build.join('; ')];
  };
  return [
    '## Evals to add',
    '',
    'No finding and no past problem points at these places, so they are listed by file and not ranked. Without an eval, nobody sees when a new wording or another model makes the answers worse.',
    '',
    ...(missing.length
      ? [
          `**Not found** at ${count(missing.length, 'place')}. Add one before you next change the prompt or the model there.`,
          '',
          ...table(['Place', 'Kind', 'What to build'], missing.map(cells)),
          '',
        ]
      : []),
    ...(unproven.length
      ? [
          `**Not proven** at ${count(unproven.length, 'place')}. The file to open may hold an eval of the place. What speaks against it stands in brackets; without a reason, it does not name the place, or the script cannot read the code there. When it covers the place and judges the answers, nothing is missing; when it does not, repair it or add one.`,
          '',
          ...table(
            ['Place', 'Kind', 'What to build', 'Open'],
            unproven.map((u) => [...cells(u), openCell(u)])
          ),
          '',
        ]
      : []),
  ];
}

/** Every harness check that may be there but was not proven, with a file to
 * open. */
function couldNotTell(graph: GraphFile, link: Link): string[] {
  const entries = unseenEntries(graph);
  if (!entries.length) return [];
  const checks = entries.reduce((n, e) => n + e.places.length, 0);
  const places = new Set(entries.flatMap((e) => e.places));
  return [
    '## Could not tell',
    '',
    `${count(checks, 'check')} at ${count(places.size, 'place')}. The file named may hold the check, or the script cannot read the code there. What speaks against it stands in brackets. Open it: when the check is there, nothing is missing; when it is not, build it.`,
    '',
    ...table(
      ['Check', 'What it does', 'Folder', 'Kind', 'Places', 'Open'],
      entries.map((e) => [
        checkName(e.requirement),
        link(e.places, e.requirement),
        nameSpan(e.folder),
        CLASSES[e.class],
        String(e.places.length),
        openCell(e),
      ])
    ),
    '',
  ];
}

/** Full mode: what the verdicts under the entries mean, and the answers left
 * out. */
function modelSection({ merged, refused, old }: Passes): string[] {
  const list = (what: string, files: readonly string[]) =>
    files.length ? [`${what}: ${files.map(nameSpan).join(', ')}`, ''] : [];
  return [
    '## Model checks (full mode)',
    '',
    `Verdicts under the first entries: ${merged.length}. For each, a model read the code around one place. **true**: the code shows that the check is missing. **false**: the code shows that the check is there. **unsure**: these lines do not decide it. A verdict is advice: it changes no gap and no priority.`,
    '',
    'Each verdict answers the script’s own prompt (its SHA-256 is checked) as a plain completion; the script cannot see whether the agent host used tools.',
    '',
    ...list('Answers refused twice and left out', refused),
    ...list(
      'Answers left from an earlier run, for a place that is no longer asked about',
      old
    ),
  ];
}

/** Every name the report uses, with the code that `graph.json` has for it. */
const nameLines = (): string[] => [
  '## What the names mean',
  '',
  ...table(
    ['Safety check', 'Code', 'What it means'],
    Object.entries(CHECKS).map(([id, [name, meaning]]) => [
      name,
      `\`${id}\``,
      meaning,
    ])
  ),
  '',
  ...table(
    ['Kind of place', 'Code'],
    Object.entries(CLASSES).map(([id, name]) => [name, `\`${id}\``])
  ),
  '',
];

/** ✓ present, ? the script cannot see it, ✗ missing. */
const mark = (t: GraphFile['touchpoints'][number], id: string) => {
  if (t.present.includes(id)) return '✓';
  return t.unknown.includes(`control:${id}`) ? '?' : '✗';
};

export function renderReport({
  graph,
  kinds,
  passes,
  project,
}: {
  graph: GraphFile;
  /** Code of a check → its kind. */
  kinds: ReadonlyMap<string, Kind>;
  passes?: Passes;
  /** Read once for the files of all places: it names what stands in the code.
   * Without it the recipes say in words what depends on the project. */
  project?: ProjectFiles;
}): string {
  const { steps, link } = buildSteps(graph, project);
  const matrix = graph.touchpoints.map((t) => {
    const ids = [...new Set([...t.requirements.required, ...t.present])];
    const byKind = KINDS.map((kind) => {
      const own = ids.filter((id) => kinds.get(id) === kind);
      const marks = own.map((id) => `${shortName(id)} ${mark(t, id)}`);
      return marks.join(', ') || '·';
    });
    const lr7 = t.requirements.lr7.map(
      (c) => `${shortName(c.id)} ${c.met === null ? '?' : c.met ? '✓' : '✗'}`
    );
    const unvetted = t.requirements.unvetted.map(
      (u) => `${shortName(u.id)} (${u.status})`
    );
    return [
      nameSpan(t.id),
      CLASSES[t.class],
      LOCALITIES[t.provider.locality],
      ...byKind,
      lr7.join(', ') || '·',
      unvetted.join(', ') || '·',
      priorityText({
        ...t.score,
        // The other unknown inputs are the checks marked ? in this row.
        unknownInputs: t.unknown.includes('blast')
          ? ['the damage a wrong answer can do']
          : [],
      }),
    ];
  });
  const checks = graph.checks.map((c) => [
    JUDGE_CHECKS[c.id],
    nameSpan(c.subject),
    c.computed ? 'computed' : 'not computed',
    nameSpan(c.detail),
  ]);
  const sources = graph.sources.map(({ id, status, command, file }) => {
    const from = command ?? file;
    return [id, status, from ? nameSpan(from) : ''];
  });
  const ai = graph.aiImpact;
  const readBy = (coverage: Coverage) =>
    graph.stack
      .filter((l) => l.coverage === coverage && l.files > 0)
      .map((l) => `${l.label} (${count(l.files, 'file')})`)
      .join(', ');
  const [byRules, bySignals] = [readBy('rules'), readBy('signals')];
  const notParsed = [
    byRules &&
      `In ${byRules} the script confirms the checks that it can follow. Where it cannot, it says "could not tell" and names the file.`,
    bySignals &&
      `In ${bySignals} it only looks for the addresses of AI providers and for agent commands.`,
  ].filter(Boolean);
  return [
    '# eval-harness report',
    '',
    usageLine(graph),
    '',
    'An **eval** is a set of known cases that shows if answers are still good. A **harness check** is code around the model, such as an input limit. One entry is one fix for all its places. [Names](#what-the-names-mean).',
    '',
    '## What to build first',
    '',
    ...whatToBuild({ graph, link, merged: passes?.merged ?? [] }),
    '',
    '## Stack',
    '',
    `Generated ${graph.generatedAt} · mode ${graph.mode}`,
    '',
    ...(graph.stack.length
      ? table(
          ['Language', 'Files', 'Manifests', 'Read by'],
          graph.stack.map((l) => [
            l.label,
            String(l.files),
            l.manifests.length
              ? nameSpan(manifestText(l.manifests))
              : manifestText([]),
            COVERAGE_TEXT[l.coverage],
          ])
        )
      : ['No code files or manifests found.']),
    ...(notParsed.length ? ['', notParsed.join(' ')] : []),
    '',
    ...evalLines(graph, link),
    ...couldNotTell(graph, link),
    ...buildLines(steps),
    '## Where AI is used',
    '',
    ...(graph.touchpoints.length
      ? [
          ...table(
            ['Folder', 'Kind', 'Places', 'Has', 'Needs', 'Could not tell'],
            usageRows(graph, kinds)
          ),
        ]
      : [usageLine(graph)]),
    '',
    ...nameLines(),
    '## Every place, check by check',
    '',
    `✓ there, ✗ missing, ? could not tell. The list of safety checks was last reviewed on ${graph.ladder.reviewedAt}. Which check a place needs, and what it weighs, is a proposal.`,
    '',
    ...table(
      [
        'Place',
        'Kind',
        'Model runs',
        ...KINDS.map((kind) => KIND_NAMES[kind]),
        'For small models',
        'Not required',
        'Priority',
      ],
      matrix
    ),
    '',
    ...(passes ? modelSection(passes) : []),
    '## Judges',
    '',
    'A judge is a model that scores answers.',
    '',
    ...(checks.length
      ? table(['Check', 'Judge', 'Status', 'Evidence'], checks)
      : ['No judges found.']),
    '',
    '## What I could not see',
    '',
    // Each line may quote a file of the repository, for example its unknown key.
    ...graph.couldNotSee.map((line) => `- ${nameSpan(line)}`),
    '',
    ...table(['Source', 'Status', 'Command or file'], sources),
    '',
    ai
      ? `ai-impact (repo level, ${ai.generatedAt}): sample ${ai.sufficient ? 'sufficient' : 'insufficient'}; git deltas: ${ai.gitDeltas.map(nameSpan).join(', ') || 'none'}. Correlation, not causation; it changes no priority.`
      : 'ai-impact: not available.',
    '',
    '### Known limits of the script',
    '',
    ...table(
      ['What it looks at', 'Can miss', 'Can report by mistake'],
      DETECTOR_LIMITS.map((r) => [...r])
    ),
    '',
  ].join('\n');
}
