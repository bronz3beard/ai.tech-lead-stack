/**
 * The checks around the AI calls of the languages that are not parsed, each
 * with the same three answers as TypeScript: present, with the files that prove
 * it; absent; or unknown, with the files to open. Pure.
 */
import path from 'node:path';

import type { Control } from './detect-controls';
import { runsOn, type Workflow } from './detect-gates';
import { HIDES_MARK, MAY_MARK, usesMadeMark } from './dotnet-marks';
import { reachedFrom } from './import-graph';
import type { Touchpoint } from './inventory-schema';
import { type AskedAt, asksIn } from './language-asks';
import {
  type Ci,
  ciFor,
  composerTest,
  EVAL_TOOLS,
  isNamedEval,
  isSurelyNamedEval,
  MAX_NAMED,
  plainRuns,
  TEST_MARKS,
} from './language-checks';
import {
  holdsTests,
  languageOf,
  linksOf,
  mentions,
  type Unit,
  unitsOf,
  withoutTextBlocks,
} from './language-links';
import { asksRealModel, mayReplace, usesLibrary } from './language-live';
import { nearOf } from './language-near';
import { foldersAbove, isProjectFile, runsTest } from './language-runs';
import { mayRunOne } from './language-singles';
import { doneIn, type Done, onlyShows } from './language-shown';
import { whatIsHanded } from './language-stand-ins';
import { addTo, closing } from './language-statements';
import { type Helpers, helpersOf, waysIn } from './language-ways';
import { lex, type Lexed } from './lex';
import { isUnwritten } from './not-written';
import { type Note, ONLY_SHOWN, ONLY_THERE } from './note';
import type { PythonTests } from './python-tests';
import { isParsed } from './required-controls';
import { isTestPath, STAND_IN_NAME } from './walk';

interface Text {
  file: string;
  text: string;
}
export interface Verdict {
  touchpointId: string;
  /** A rung id or an LR7 check id. */
  rung: string;
  state: 'present' | 'absent' | 'unknown';
  evidence: string[];
}
/** Who asks for one AI call. */
type Asks = ReturnType<ReturnType<typeof asksIn>>;
/** An AI call, and all that a check of it may read. */
interface Place {
  touchpoint: Pick<Touchpoint, 'id' | 'file' | 'line' | 'class'>;
  own: Unit;
  /** Tests of its language, files in test folders, and helpers of tests that
   * may reach any file. */
  tests: readonly Test[];
  /** The files that surely use its file, or may, through others too. */
  users: ReadonlySet<string>;
  maybeUsers: ReadonlySet<string>;
  /** The files with a test that surely comes to it. */
  coming: ReadonlySet<string>;
  /** Whether a call in the same file gets only an empty value, with which it
   * may end before the AI call. */
  getsNothingAt: (unit: Unit, at: number) => boolean;
  /** Whether all that a file asks for it gets nothing else. */
  endsBefore: (file: string) => boolean;
  helpers: Helpers;
  /** Files of its language that could not be read. */
  unread: readonly string[];
  /** Tests in other languages that call a running program. */
  strangers: readonly string[];
  ci: Ci;
  takes: ReturnType<typeof runsTest>;
  /** Whether the plain command of its test tool surely takes a file. */
  isPlain: (file: string) => boolean;
}
interface Test {
  unit: Unit;
  /** The file it is in. */
  file: string;
  holds: boolean;
  /** Has a mark that may leave out the tests that use it. */
  isSwitch: boolean;
  /** Holds a test, and nothing says that it may not run. */
  isSure: boolean;
  /** Starts a program, calls a web address or gets its objects from a
   * container: it may reach any file. */
  isOutside: boolean;
}

const verdictOn =
  (t: Pick<Touchpoint, 'id'>) =>
  (
    rung: string,
    state: Verdict['state'],
    evidence: readonly string[]
  ): Verdict => ({
    touchpointId: t.id,
    rung,
    state,
    evidence: [...new Set(evidence)].slice(0, MAX_NAMED),
  });

/** Rust keeps tests inside the code file. They are read as a file next to it,
 * so that what only the tests use is not taken for something the code uses. */
const IN_FILE = '/(tests).rs';
const fileOf = (u: Pick<Unit, 'file'>) => u.file.replace(IN_FILE, '.rs');
const blank = (text: string) => text.replace(/[^\n]/g, ' ');
/** Where the item after an attribute ends: at `;` or its closing brace. */
function itemEnd(code: string, from: number) {
  let depth = 0;
  const sign = /[;{}]/g;
  sign.lastIndex = from;
  for (let m = sign.exec(code); m; m = sign.exec(code)) {
    if (m[0] === '{') depth++;
    else if (m[0] === '}') depth--;
    if (depth <= 0) return m.index + 1;
  }
  return code.length;
}
function splitTests({ file, text }: Text): Text[] {
  if (!file.endsWith('.rs') || isTestPath(file) || /\btests?\.rs$/.test(file))
    return [{ file, text }];
  const { code } = lex({ file, text });
  let [own, tests, at] = ['', '', 0];
  for (const m of code.matchAll(/#\[([^\]\n]{0,300})\]/g)) {
    const isTest = /\b(?:test|rstest|test_case)\b/.test(m[1]);
    // `#[cfg_attr(test, …)]` only adds something to code of the product.
    const isCode = /\bnot\s{0,9}\(|^\s*cfg_attr\(\s*test\s*,/.test(m[1]);
    if (m.index < at || !isTest || isCode) continue;
    const end = itemEnd(code, m.index + m[0].length);
    own += text.slice(at, m.index) + blank(text.slice(m.index, end));
    tests += blank(text.slice(at, m.index)) + text.slice(m.index, end);
    at = end;
  }
  if (at === 0) return [{ file, text }];
  return [
    { file, text: own + text.slice(at) },
    { file: file.replace(/\.rs$/, IN_FILE), text: tests },
  ];
}
/** A file without the tests that Rust keeps in it. */
export const ownPart = (t: Text): Text => splitTests(t)[0];

/** Words that switch a test off, wherever they stand. What a test does before
 * it comes to the call is read in `language-ways.ts`. */
const MAY_SKIP =
  /skip|pending|->todo\(|disabled|incomplete|inconclusive|\bAssert\.Pass\(|\bignored?\b|\bxit\b|\bx(?:describe|context)\b|\bassum(?:e|ption)|(?:enabled|disabled)(?:if|on)|^[ \t]*#if\b/im;
/** Dart runs only this test of the file. */
const IS_ALONE = /\bsolo\s{0,9}:(?!\s{0,9}false\b)/;
const maySkip = ({ language, lexed: { code } }: Unit) =>
  MAY_SKIP.test(code) || (language === 'dart' && IS_ALONE.test(code));
/** Go: what gets only the test asks something of it, and may end it:
 * `keys.Need(t, "OPENAI_API_KEY")`. `require.NoError(t, err)` checks a value. */
const GETS_ONLY_TEST =
  /(?:^|[{;])[ \t]*(\w+)\.(\w+)\([ \t]*(?:tb?|\w+\.T\(\))(?:,[ \t]*(?:(["`]) *\3|\d[\w.]*|true|false))*\)(?=[ \t]*(?:$|[;}]))/gm;
/** `key := keys.Need(t, "OPENAI_API_KEY")`: the name of a setting and nothing
 * else, unlike `assert.Equal(t, "NEEDS_REVIEW", got)`. */
const ASKS_A_SETTING =
  /(?<![\w.])(\w+)\.(\w+)\([ \t]*(?:tb?|\w+\.T\(\))(?:,[ \t]*["`][A-Z][A-Z\d]*(?:_[A-Z\d]+)+["`])+\)/g;
/** What it runs when the test is over. */
const RUNS_LAST = /\.Cleanup(?=\()|\bdefer[ \t]+func\(\)[ \t]*(?=\{)/g;
/** Stands last in a test. */
const IS_LAST = /^[ \t]*\n\}/;
/** Whether a function of a library may end a test of the file. `packages` are
 * those of the repository: what they do is read. */
function mayEndByLibrary(u: Unit, packages: ReadonlySet<string>) {
  if (u.language !== 'go') return false;
  // `github.com/acme/keys/v2` is `keys`.
  const imports = new Map(
    [...u.imports].map(([as, from]) => [
      /^v\d+$/.test(as) ? path.posix.basename(path.posix.dirname(from)) : as,
      from,
    ])
  );
  const { code, uncommented } = u.lexed;
  const late = [...code.matchAll(RUNS_LAST)].map((m) => {
    const open = m.index + m[0].length;
    return [open, open + closing(code.slice(open, open + 5_000), 0)];
  });
  return [
    ...code.matchAll(GETS_ONLY_TEST),
    ...uncommented.matchAll(ASKS_A_SETTING),
  ].some(({ 0: all, 1: name, 2: does, index }) => {
    const from = imports.get(name) ?? '';
    // The library of Go has no dot in the first part of its names.
    const isOther = /^[^/]+\./.test(from) && !packages.has(from);
    // `httpmock.Activate(t)`, `gomega.RegisterTestingT(t)`, `env.Set(t, …)`
    if (!isOther || /^(?:Activate|Register|Set)/.test(does)) return false;
    const isInTest = code.startsWith(
      '\nfunc Test',
      code.lastIndexOf('\nfunc ', index)
    );
    const isLast = isInTest && IS_LAST.test(code.slice(index + all.length));
    return !isLast && !late.some(([a, b]) => a < index && index < b);
  });
}
/** Attributes and annotations that tie a test to a system or a setting, by the
 * words that their names have in every test library. */
const ON_A_CONDITION =
  /(?:[@[]\\?|,\s{0,9}(?=\w{1,99}\())(?:\w{1,60}[.\\]){0,9}\w{0,60}?(?:Platform|JreRange|Condition(?:al)?|Requires?|Only|Unless|If)(?![a-z])|@Test\([^()]{0,500}\benabled\b/;
const HAS_ATTRIBUTES = new Set(['jvm', 'dotnet', 'php', 'dart']);
/** The systems and processors of `go tool dist list`, and older ones: Go takes
 * a file that ends in one only there. */
const GO_ONLY_ON = new RegExp(
  `_(?:${'aix android darwin dragonfly freebsd hurd illumos ios js linux nacl netbsd openbsd plan9 solaris wasip1 windows zos 386 amd64 arm arm64 loong64 mips mips64 mips64le mipsle ppc64 ppc64le riscv64 s390x sparc64 wasm'.replaceAll(' ', '|')})_test\\.go$`
);
/** An abstract class runs only through one that is made from it. */
const isAllAbstract = ({ code }: Lexed) =>
  /\babstract\s{1,9}(?:\w{1,20}\s{1,9}){0,2}class\b/.test(code) &&
  !/(?<!\babstract\s{1,9}(?:\w{1,20}\s{1,9}){0,2})(?<![.:])\bclass\s{1,9}\w/.test(
    code
  );
const HAS_ABSTRACT = new Set(['jvm', 'dotnet', 'php']);
/** Kotest runs no `xtest`, and none named `!…`; `f:…` and `ftest` stop all
 * others. */
const isOffInKotest = ({ code, strings }: Lexed) =>
  /:\s{0,9}\w{1,20}Spec\(/.test(code) &&
  (/\b[fx](?:test|then|should|scenario|expect|given|when|feature|context|describe|it)\(|\benabled\s{0,9}=/i.test(
    code
  ) ||
    strings.some((s) => /^(?:!|f:)/.test(s.text)));
const mayNotRun = (u: Unit, text: string) =>
  maySkip(u) ||
  (u.language === 'go' &&
    (/^\/\/[ \t]*(?:go:build|\+build)\b/m.test(text) ||
      GO_ONLY_ON.test(u.file) ||
      // Go reads no file whose name starts with one of these signs.
      /(?:^|\/)[._][^/]*$/.test(u.file))) ||
  (HAS_ATTRIBUTES.has(u.language) && ON_A_CONDITION.test(u.lexed.code)) ||
  // PHPUnit reads these lines in the comments.
  (u.language === 'php' && /@requires\b/.test(text)) ||
  (u.language === 'dart' &&
    /(?:@TestOn\(|\btestOn:)(?!\s{0,9}["']vm["'])/.test(u.lexed.uncommented)) ||
  (HAS_ABSTRACT.has(u.language) && isAllAbstract(u.lexed)) ||
  (u.language === 'rust' &&
    /#!?\[\s{0,9}cfg(?:_attr)?\s{0,9}\((?!\s{0,9}test\s{0,9}\))/.test(
      u.lexed.code
    )) ||
  (u.language === 'swift' && /\.(?:en|dis)abled\(/.test(u.lexed.code)) ||
  // `Explicit` tests run only by name. The filter that keeps evals away from
  // pull requests leaves out the others.
  (u.language === 'dotnet' &&
    (/\bExplicit\b/.test(u.lexed.code) ||
      /"kind"\s{0,9},\s{0,9}"eval"/.test(u.lexed.uncommented))) ||
  (u.language === 'jvm' && isOffInKotest(u.lexed));

/** Helpers that a tool loads for every test. */
const FOR_ALL =
  /(?:^|\/)(?:\w+_helper\.(?:rb|exs)|support\/.*\.rb|(?:Pest|bootstrap)\.php)$/;
const TEST_MAIN = /^func TestMain\(/m;
/** Whether a `TestMain` may end before it runs the tests. */
function mayEndFirst(u: Unit) {
  const starts = [
    ...u.body.matchAll(
      /^func \w+\((\w+) \*testing\.M\)(?:.*\}$|[\s\S]*?^\})/gm
    ),
  ].flatMap((main) =>
    [...main[0].matchAll(new RegExp(`\\b${main[1]}\\b(?! \\*)`, 'g'))].map(
      (m) => main.index + m.index
    )
  );
  return !waysIn({ ...u, code: u.body }).comesTo(starts, true);
}

const PROGRAM =
  /\bexec\.Command\b|\bProcessBuilder\b|\bgetRuntime\b|\bProcess(?:\.(?:Start|start|run)\b|\()|\bCommand::|\bsubprocess\b|\bPopen\b|\bchild_process\b|\bSystem\.cmd\b|\bOpen3\b|\b(?:proc_open|shell_exec|passthru|system|spawn|popen)\b|\bcargo_bin\b|\bassert_cmd\b/;
/** Web clients. Their address may stand in another file or in a setting. */
const CLIENT =
  /\bhttp\.(?:get|post|put|patch|delete|head|request|newrequest|\w{0,20}client)|\bgrpc\.(?:Dial|NewClient)|\bNet::HTTP\b|\b(?:Faraday|HTTParty|RestClient|RestAssured|RestTemplate|WebClient|HttpClient|HttpURLConnection|HttpRequest|OkHttpClient|GuzzleHttp|URLSession|HTTPoison|Tesla|Finch|Dio|ureq|reqwest|hyper|httpx|aiohttp|urllib|axios|supertest|undici|puppeteer|playwright)\b|\bcurl_init\b|\bReq\.|\brequests\.|\bfetch\(/i;
const SERVER =
  /\bhttptest\b|\bMockMvc\b|\bTestRestTemplate\b|\bWebTestClient\b|\btestApplication\b|\bWebApplicationFactory\b|\bTestServer\b|\bRack::Test\b|\bCapybara\b|\bvisit\b|\b(?:Kernel|Web|Api)TestCase\b|\boneshot\b|\bXCUIApplication\b|\bIntegrationTestWidgetsFlutterBinding\b|\bConnCase\b|~p"/;
const CONTAINER =
  /@(?:\w+\.)*(?:\w{0,40}(?:Spring|Quarkus|Micronaut|WebMvc|DataJpa)\w{0,40}Test|Autowired|Inject|InjectMocks|Resource|MockBean)\b|\bGet(?:Required)?Service\b|\b(?:app|resolve)\(|->app\b|\bgetContainer\b/;
/** Rails and Laravel find the code behind the name of an address or command. */
const FRAMEWORK =
  /\bActionDispatch::\w|\bActionController::TestCase\b|\btype(?::|\s{0,9}=>)\s{0,9}:(?:request|controller|system|feature)\b|(?<![.\w$>])(?:get|post|put|patch|delete)[ \t(]{1,9}(?::\w|\w+_(?:path|url)\b)|\$this(?:\s{0,99}->\w{1,60}\((?:[^()]|\((?:[^()]|\([^()]{0,99}\)){0,200}\)){0,500}\)){0,9}\s{0,99}->(?:get|post|put|patch|delete|options|head|json|call|artisan|actingAs|\w{1,20}Json)\(|\bPest\\Laravel\b|\bLivewire::(?:test|visit)\(/;
/** Rails and RSpec know by its folder that a test makes requests. */
const REQUESTS =
  /(?:^|\/)(?:spec\/(?:requests|system|features|controllers)|test\/(?:integration|system|controllers))\/.*\.rb$/;
const isOutside = ({ file, lexed: { code, strings } }: Unit) =>
  REQUESTS.test(file) ||
  [PROGRAM, CLIENT, SERVER, CONTAINER, FRAMEWORK].some((p) => p.test(code)) ||
  strings.some((s) => /^(?:(?:https?|wss?):\/\/|\/\w)/.test(s.text));
/** A test in another language reaches this code in no other way. */
const callsProgram = (text: string) =>
  [PROGRAM, CLIENT, /\blocalhost\b|\b127\.0\.0\.1\b/].some((p) => p.test(text));
/** Code outside a test folder that only tests use, by its name or by the test
 * library it uses. */
const isHelper = ({ file, lexed }: Unit) =>
  /(?:^|[/_.-])e2e/i.test(file) ||
  (file.match(/[A-Z]+(?![a-z])|[A-Z]?[a-z]+/g) ?? []).some((word) =>
    /^(?:tests?|testing|test(?:utils?|kit|helpers?|support|lib|env)|fixtures?|acceptance)$/i.test(
      word
    )
  ) ||
  /\btesting\.(?:T|TB|B|M)\b|\b(?:org\.junit|XUnit|NUnit|XCTest|PHPUnit|ExUnit|kotest|testcontainers|flutter_test|package:test)\b/i.test(
    lexed.uncommented
  );
const isStranger = ({ file, text }: Text) =>
  isTestPath(file) && callsProgram(text);

/** Where the tests in a file of Rust call the function around a line: by its
 * name, or on a value made from its type. The same name on another value, such
 * as `tx.send(1)`, is another function. */
function callsAt({
  own,
  line,
  tests: {
    lexed: { code },
  },
}: {
  own: Unit;
  line: number;
  tests: Unit;
}): number[] {
  const last = (pattern: RegExp) =>
    [...own.lexed.code.matchAll(pattern)]
      .filter((m) => own.lexed.lineAt(m.index) <= line)
      .at(-1)?.[1];
  const name = last(/\bfn[ \t]+(\w+)/g);
  if (!name) return [];
  // `impl<C: Into<Client>> Ask for Asker<C>`: the last name is the type.
  const type = last(/\bimpl\b([^{;]{0,300})\{/g)
    ?.replace(/\bwhere\b[\s\S]*/, '')
    .split(/<[^<>]*>/)
    .join('')
    .split(/<[^<>]*>/)
    .join('')
    .match(/(\w+)\s*$/)?.[1];
  const module = /([^/]+?)(?:\/mod)?\.rs$/.exec(own.file)?.[1] ?? '';
  const mine = new Set(['self', 'super', 'Self', module, type]);
  if (/^(?:lib|main)$/.test(module)) mine.add('crate');
  /** Whether `crate::ask::` leads to this file: its last name says it. */
  const isMine = (path: string) => !path || mine.has(path.split('::').at(-2));
  const call = `${name}\\s{0,9}\\(`;
  const PATH = '(?<![.\\w:])((?:\\w+::)*)';
  const found = (pattern: string) => [
    ...code.matchAll(new RegExp(pattern, 'g')),
  ];
  // `use crate::cache::{ask, Entry};` and a function of the tests themselves.
  const isAnother =
    found(`\\bfn\\s{1,9}${name}\\b`).length > 0 ||
    found(
      `\\buse\\s{1,9}((?:\\w+::)+)(?:${name}\\b|\\{[^{}]{0,2000}\\b${name}\\b)`
    ).some((m) => !isMine(m[1]));
  const calls = found(`(?<!\\bfn\\s{1,9})${PATH}${call}`).filter((m) =>
    m[1] ? isMine(m[1]) : !isAnother
  );
  /** Where the name stands. */
  const at = (m: RegExpMatchArray) => m.index! + m[0].lastIndexOf(name);
  if (!type) return calls.map(at);
  const values = new Set(
    found(`\\blet\\s{1,9}(?:mut\\s{1,9})?(\\w+)[^;]{0,300}?\\b${type}\\b`).map(
      (m) => m[1]
    )
  );
  const onValues = [
    ...found(`\\b(\\w+)\\s{0,9}\\.\\s{0,9}${call}`).filter((m) =>
      values.has(m[1])
    ),
    ...found(
      `\\b${type}(?:::\\w{1,60})?\\s{0,9}[({][^;]{0,300}?[)}]\\s{0,9}\\.\\s{0,9}${call}`
    ),
  ];
  return [...calls, ...onValues].map(at);
}

/** Where the tests in the file of the call itself ask for it. */
const inFile = ({ own, touchpoint: t }: Place, tests: Unit) =>
  callsAt({ own, line: t.line, tests });
/** Whether a test surely comes to the call. */
const comesTo = (p: Place, { unit, file }: Pick<Test, 'unit' | 'file'>) =>
  file === p.touchpoint.file
    ? waysIn({ ...unit, code: unit.lexed.code }, p.helpers).comesTo(
        inFile(p, unit).filter((at) => !p.getsNothingAt(unit, at)),
        true
      )
    : p.coming.has(unit.file);

/** `CL-TEST` and `CL-GATE`: tests that use the call, and whether every pull
 * request runs one of them and fails with it. */
function testVerdicts(p: Place): Verdict[] {
  const { touchpoint: t, own, tests, users, ci } = p;
  const using = tests.filter(({ unit, file }) =>
    file === t.file ? inFile(p, unit).length > 0 : users.has(unit.file)
  );
  const sure = using.filter((x) => x.isSure && comesTo(p, x));
  const verdict = verdictOn(t);
  const names = (list: readonly Test[]) => list.map((x) => x.file);
  const runs = ci.whole.flatMap((run) =>
    names(sure)
      .filter((file) => p.takes({ run, file, language: own.language }))
      .map((file) => ({ file, workflow: run.workflow.file }))
  );
  // The settings of the project may leave out a test for whoever runs it.
  const taken = names(sure).filter(
    (file) => runs.some((r) => r.file === file) || p.isPlain(file)
  );
  const found = taken.length ? [verdict('CL-TEST', 'present', taken)] : [];
  if (runs.length > 0)
    return [
      ...found,
      verdict('CL-GATE', 'present', [runs[0].workflow, runs[0].file]),
    ];
  const endsBefore = ({ unit, file }: Test) => {
    if (file !== t.file) return p.endsBefore(unit.file);
    const asks = inFile(p, unit);
    return asks.length > 0 && asks.every((at) => p.getsNothingAt(unit, at));
  };
  const near = tests.filter(
    (x) =>
      x.file === t.file ||
      x.isOutside ||
      p.maybeUsers.has(x.unit.file) ||
      mentions(x.unit, own)
  );
  const maybe = [
    ...[...using, ...near].map((x) =>
      endsBefore(x) ? `${x.file}: it may end before the model is asked` : x.file
    ),
    ...p.unread,
  ];
  const running = [
    ...ci.unclear,
    ...(maybe.length
      ? [...ci.some, ...ci.whole.map((w) => w.workflow.file)]
      : []),
    ...(p.strangers.length ? ci.foreign : []),
  ];
  return [
    ...found,
    running.length === 0
      ? verdict('CL-GATE', 'absent', names(using))
      : verdict('CL-GATE', 'unknown', [
          running[0],
          ...maybe,
          ...(ci.foreign.length ? p.strangers : []),
        ]),
  ];
}

/** Where a program starts. The other languages run the file from its top. */
const PROGRAMS: Readonly<Record<string, RegExp>> = {
  go: /^func main\(\)/m,
  jvm: /\bvoid[ \t]{1,9}main\b|\bfun[ \t]{1,9}main[ \t]{0,9}\(|\bextends[ \t]{1,9}App\b/,
  // Or statements outside of any class.
  dotnet:
    /\b(?:void|int|Task(?:<int>)?)[ \t]{1,9}Main\b|<EntryPoint>|^(?:(?:var|await|foreach|return)\b|[A-Z][\w.]{0,200}\()/m,
  rust: /^(?:pub[ \t]+)?(?:async[ \t]+)?fn[ \t]+main\b/m,
  swift: /@main\b/,
  dart: /^[\w<>? \t]{0,60}\bmain\(/m,
};
/** Something that waits for requests: a part of the product, not an eval. */
const SERVES =
  /\b(?:listen\w*|serve\w*|HandleFunc|NewServer|embeddedServer|FastAPI|Flask|Starlette|run_app|MapGet|MapPost)[ \t]{0,9}\(|\b(?:SpringApplication|SpringBootApplication|Javalin|WebApplication|HttpServer|HttpListener|TcpListener|axum|actix_web|rocket|uvicorn|gunicorn|streamlit|gradio|Sinatra|WEBrick|Rack|Bandit|Cowboy|Plug|Vapor)\b|\b(?:gin|fiber|chi|mux)\.\w|\becho\.New\b|\$_(?:GET|POST|REQUEST)\b/i;
/** A line that only declares something, or loads other code. */
const DECLARES =
  /^(?:@|(?:(?:async[ \t]+)?def|class|module|defmodule|function|readonly|private|protected|public|final|abstract|interface|trait|enum|import|from|require\w*|include\w*|use|using|alias|namespace)\b)/;
const NAMED = /^(?:async[ \t]+)?(?:def|function|class)[ \t]+(\w+)/gm;
/** The names in a line of which something is called: `Ask` and `run` of
 * `Ask.run(q)`, but none of `[views.answer]` and `Ask::class`. */
const CALLED =
  /\b\w+(?=(?:(?:\.|::|->)\w+[!?]?){0,9}(?:\(|\/\d)|::class\)->\w+\()/g;
/** Ruby needs no brackets. */
const CALLED_IN_RUBY = /\b\w+(?=\s{0,9}(?:\(|\.\w))|^\w+(?![ \t]*[=,])/g;
/** The names that are called in the code that runs when a script starts. */
function calledAtTop(code: string, called: RegExp) {
  const names = new Set<string>();
  let isBody = false;
  for (const line of code.split('\n')) {
    // These signs start no statement: the line goes on with what is above it.
    if (/^[^\s{})\]"']/.test(line)) isBody = DECLARES.test(line);
    if (!isBody) for (const name of line.match(called) ?? []) names.add(name);
  }
  return names;
}
const NO_EVAL = 'it is perhaps no eval';
/** Why an eval is no proof that does nothing else with its answers. */
const NO_JUDGE: Partial<Record<Done, string>> = {
  shows: ONLY_SHOWN,
  looks: ONLY_THERE,
};
/** Ruby: here the library that answers for the net lets the calls through. */
const ASKS_THE_NET = /\bWebMock\.(?:allow_net_connect|disable)!/g;
/** Laravel and Symfony start these by their name: `php artisan eval:tagger`. */
const COMMAND = /\bextends\s+Command\b/;
/** A file that may be an eval, with what it does in any case. */
interface EvalFile {
  /** Its name in the links, and the file it is in. */
  id: string;
  file: string;
  language: string;
  /** Not there for Python: what it may use is not known. */
  unit?: Unit;
  isTest: boolean;
  isProgram: boolean;
  /** Why it is no proof in any case: its name alone does not say that it is an
   * eval, it waits for requests, or its model is not a real one. */
  doubt?: string;
  /** The names a script calls when it is started. */
  top: ReadonlySet<string>;
  /** Python: `if __name__ == "__main__":` */
  isScript: boolean;
  /** Code that is no eval and no test uses it. */
  isProduct: boolean;
  /** Whether it proves something about a call that it leads to. */
  proves: (call: Pick<Place['touchpoint'], 'file' | 'line'>) => boolean;
  /** Python: whether it only looks if there is an answer. */
  isWeak?: EvalFile['proves'];
}
function evalFile({
  id,
  language,
  lexed,
  unit,
  hidesMarks = false,
}: Pick<EvalFile, 'id' | 'language' | 'unit'> & {
  lexed: Lexed;
  hidesMarks?: boolean;
}): Omit<EvalFile, 'isProduct' | 'proves' | 'isWeak'> {
  const program = PROGRAMS[language];
  const code =
    language === 'php' || language === 'ruby'
      ? withoutTextBlocks({ file: id, lexed })
      : lexed.code;
  const file = fileOf({ file: id });
  const isTest =
    (!hidesMarks && (TEST_MARKS[language]?.test(code) ?? false)) ||
    (language === 'dotnet' && usesMadeMark(code)) ||
    (unit !== undefined && holdsTests(unit));
  const isOff =
    language === 'ruby' &&
    (/\bx(?:describe|context)\b/.test(code) ||
      (!isTest && /\bx(?:it|specify|example)\b/.test(code)));
  const doubt = () => {
    if (!isSurelyNamedEval(file) || SERVES.test(code)) return NO_EVAL;
    if (isOff) return 'a part of it is switched off';
    // In Python the lines that run are known: `python-proofs.ts` reads those.
    if (
      (isTest || language !== 'python') &&
      STAND_IN_NAME.test(code.replace(ASKS_THE_NET, ''))
    )
      return 'a name in it says that its model may be faked';
  };
  return {
    id,
    file,
    language,
    unit,
    isTest,
    isProgram:
      (program?.test(code) ?? false) ||
      id.endsWith('/main.swift') ||
      (language === 'php' && COMMAND.test(code)),
    doubt: doubt(),
    top: program
      ? new Set()
      : calledAtTop(code, language === 'ruby' ? CALLED_IN_RUBY : CALLED),
    isScript: language === 'python' && /^if __name__\s*==/m.test(code),
  };
}

/** `CL-EVAL`: an eval that runs the call. */
function evalVerdict({
  touchpoint: t,
  own,
  evals,
  code,
  users,
  maybeUsers,
  asks,
  does,
  startsUse,
  mayBelong,
  live,
}: Pick<Place, 'touchpoint' | 'users' | 'maybeUsers'> & {
  own?: Unit;
  evals: readonly string[];
  /** Those in the language of the call. */
  code: readonly EvalFile[];
  /** Whether it asks for the call, and not only for what stands beside it. */
  asks: (e: EvalFile) => boolean;
  /** What it does with the answers. */
  does: (e: EvalFile) => Done;
  /** Whether a script leads to the call from its top. */
  startsUse: (e: EvalFile) => boolean;
  /** Whether any other file may still be its eval, once there is a program
   * that runs evals of something else. */
  mayBelong: (file: string) => boolean;
  /** The other tests that ask the model itself: each may be an eval under
   * another name. */
  live: () => readonly string[];
}): Verdict {
  const verdict = verdictOn(t);
  // The file of the call is never its own eval.
  const others = code.filter((e) => e.file !== t.file);
  // Where the product itself evaluates something, a test with that word in its
  // name is an ordinary test.
  const isWordOfProduct = code.some(
    (e) => e.isProduct && isSurelyNamedEval(e.file)
  );
  /** Why one that asks for the call proves nothing about it. */
  const whyNot = (e: EvalFile) => {
    if (e.isProduct || e.doubt === NO_EVAL || (e.isTest && isWordOfProduct))
      return NO_EVAL;
    // In Python the proof itself follows a script from its top.
    const starts = e.isProgram || e.language === 'python' || startsUse(e);
    if (!e.isTest && !starts) return 'nothing was found that runs it';
    if (!e.proves(t) && e.isWeak?.(t)) return ONLY_THERE;
    // `python-proofs.ts` does not say more.
    if (!e.proves(t))
      return e.language === 'python'
        ? 'it was not seen to ask the real model and judge its answers'
        : 'its model is faked';
    return NO_JUDGE[does(e)] ?? e.doubt;
  };
  const asking = others
    .filter((e) => users.has(e.id) && asks(e))
    .map((e) => ({ file: e.file, reason: whyNot(e) }));
  const proof = asking.filter((e) => !e.reason);
  if (proof.length)
    return verdict(
      'CL-EVAL',
      'present',
      proof.map((e) => e.file)
    );
  const files = new Set(others.map((e) => e.file));
  const mayUse = new Set(
    others
      .filter(
        ({ id, unit }) =>
          !unit ||
          !own ||
          users.has(id) ||
          maybeUsers.has(id) ||
          isOutside(unit) ||
          mentions(unit, own)
      )
      .map((e) => e.file)
  );
  const hasEval = others.some(
    (e) =>
      !e.doubt &&
      (e.isTest ||
        e.isProgram ||
        (e.top.size > 0 && isSurelyNamedEval(path.posix.dirname(e.file))))
  );
  const reasons = new Map(asking.map((e) => [e.file, e.reason]));
  const named = evals
    .filter((f) =>
      files.has(f) ? mayUse.has(f) : f === t.file || !hasEval || mayBelong(f)
    )
    .map((f) => (reasons.has(f) ? `${f}: ${reasons.get(f)}` : f));
  // A Python test that asks the real model is named only without an eval.
  const real = own || named.length === 0 ? live() : [];
  const maybe = [
    ...named,
    ...real.map(
      (f) => `${f}: it may ask the real model, but is perhaps no eval`
    ),
  ];
  return maybe.length
    ? verdict('CL-EVAL', 'unknown', maybe)
    : verdict('CL-EVAL', 'absent', [...files]);
}

const partsOf = (text: string) => text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
/** Whether a file that is not in the language of the call may be its eval.
 * Data belongs to a program that reads it, unless it is named as the call's
 * file; other code reaches the call only through a running program. */
function mayBeEval({
  file,
  text,
  names,
}: {
  file: string;
  text?: string;
  /** The name of the call's file, then the names in it. */
  names: readonly string[];
}): boolean {
  // The settings of a tool, and files known by what is in them.
  if (EVAL_TOOLS.test(file) || !isNamedEval(file) || file.startsWith('.'))
    return true;
  if (/\.(?:jsonl?|csv|tsv|ya?ml|txt|md)$/.test(file))
    return file.toLowerCase().includes(names[0].toLowerCase());
  if (text === undefined || callsProgram(text)) return true;
  const said = new Set(partsOf(text));
  return names.some((name) => partsOf(name).every((p) => said.has(p)));
}

/** Who uses a file, for a graph of what each file uses. */
function reversed(graph: ReadonlyMap<string, readonly string[]>) {
  const out = new Map<string, string[]>();
  for (const [from, to] of graph)
    for (const file of to) {
      const list = out.get(file);
      if (list) list.push(from);
      else out.set(file, [from]);
    }
  return out;
}
/** The result for each key, worked out once. */
function once<T>(work: (key: string) => T) {
  const done = new Map<string, T>();
  return (key: string): T => {
    const known = done.get(key);
    if (known !== undefined) return known;
    const result = work(key);
    done.set(key, result);
    return result;
  };
}

export function languageVerdicts({
  touchpoints,
  texts,
  unread = [],
  otherTests = [],
  evals,
  pythonLinks = new Map(),
  pythonProves = () => () => true,
  workflows,
  otherCi,
}: {
  touchpoints: readonly Place['touchpoint'][];
  /** What is not parsed: code, tests and project files (`isProjectFile`). */
  texts: readonly Text[];
  /** Files of that kind that could not be read. */
  unread?: readonly string[];
  /** Tests in parsed files. */
  otherTests?: readonly Text[];
  /** From `evalEvidence`. */
  evals: readonly string[];
  /** Which Python file imports which, from `python-tests.ts`. */
  pythonLinks?: ReadonlyMap<string, readonly string[]>;
  pythonProves?: PythonTests['proves'];
  workflows: readonly Workflow[];
  /** CI files that are not read. */
  otherCi: readonly string[];
}): Verdict[] {
  const parts = texts.flatMap(splitTests);
  const units = unitsOf(parts);
  const unwritten = new Set(
    parts.filter((t) => isUnwritten(t.text)).map((t) => t.file)
  );
  const byFile = new Map(units.map((u) => [u.file, u]));
  const textOf = new Map(texts.map((t) => [t.file, t.text]));
  const { sure, maybe, through } = linksOf(units);
  const links = new Map([...sure, ...pythonLinks]);
  const [sureUsers, maybeUsers] = [reversed(links), reversed(maybe)];
  const project = runsTest(texts);
  // An unread setting may leave any test out.
  const isBlind = unread.some(isProjectFile);
  const takes: Place['takes'] = (q) => !isBlind && project(q);
  /** Whether `[Fact]` may be an attribute of the project. */
  const hidesMarks = once(
    (language) =>
      language === 'dotnet' &&
      units.some(
        (u) =>
          u.language === language && u.names.some((n) => HIDES_MARK.test(n))
      )
  );
  const packages = new Set(units.map((u) => u.home));
  const testsOf = once((language) => {
    const isHidden = hidesMarks(language);
    const found = units
      .filter((u) => u.language === language)
      .flatMap((unit): Test[] => {
        const { code } = unit.lexed;
        const isMarked =
          holdsTests(unit) || (TEST_MARKS[language]?.test(code) ?? false);
        const holds =
          isMarked || (language === 'dotnet' && MAY_MARK.test(code));
        const file = fileOf(unit);
        const mayReach = isOutside(unit);
        const isSwitch = maySkip(unit) || mayEndByLibrary(unit, packages);
        return holds ||
          isTestPath(file) ||
          file !== unit.file ||
          ((mayReach || isSwitch) && isHelper(unit))
          ? [
              {
                unit,
                file,
                holds,
                isSwitch,
                isSure:
                  isMarked &&
                  !isHidden &&
                  !isSwitch &&
                  !isSurelyNamedEval(file) &&
                  !mayNotRun(unit, textOf.get(file) ?? ''),
                isOutside: mayReach,
              },
            ]
          : [];
      });
    const switches = found.filter((x) => x.isSwitch);
    const mayBeOff = reachedFrom({
      graph: sureUsers,
      from: switches.map((x) => x.unit.file),
    });
    /** What helpers without a test of their own declare. A test file has names
     * that mean nothing elsewhere. */
    const names = new Set(
      switches
        .filter((x) => !x.holds)
        .flatMap((x) => x.unit.declares)
        .map((name) => name.slice(name.lastIndexOf('.') + 1))
    );
    /** The files of a Go package share their names, so here they do. */
    const shared = language === 'go' ? switches.map((x) => x.unit) : [];
    const usesSwitch = ({ file, words, names: own }: Unit) =>
      [...words].some((w) => names.has(w) && !own.includes(w)) ||
      shared.some(
        (u) =>
          u.file !== file &&
          path.posix.dirname(u.file) === path.posix.dirname(file) &&
          u.names.some((name) => words.has(name))
      );
    const isAllOff =
      found.some(
        (x) => FOR_ALL.test(x.file) && /skip|\bexit\b/i.test(x.unit.lexed.code)
      ) ||
      mayRunOne({
        language,
        tests: found.map((x) => x.unit),
        options: texts.filter((t) =>
          path.posix.basename(t.file).startsWith('.rspec')
        ),
        files: new Set(byFile.keys()),
        isUnread: unread.some((f) => languageOf(f) === language),
      });
    /** Folders whose tests start in a `TestMain` that may end early. */
    const mains = new Set(
      found
        .filter(
          ({ unit }) =>
            // Ends all tests, or drops the result of `m.Run()`.
            /\bos\.Exit\(0\)/.test(unit.body) ||
            (TEST_MAIN.test(unit.body) && mayEndFirst(unit))
        )
        .map((x) => path.posix.dirname(x.file))
    );
    const written = found.filter((x) => !unwritten.has(x.unit.file));
    return written.map((x) => ({
      ...x,
      isSure:
        x.isSure &&
        !isAllOff &&
        !mayBeOff.has(x.unit.file) &&
        !usesSwitch(x.unit) &&
        !mains.has(path.posix.dirname(x.file)),
    }));
  });
  /** The files of a language that are there for its tests, with what they
   * declare. */
  const helpersIn = once((language) => {
    const tests = new Set(testsOf(language).map((x) => x.unit));
    const found = units.filter(
      (u) => u.language === language && (tests.has(u) || isHelper(u))
    );
    return { files: new Set(found), ...helpersOf(found) };
  });
  /** Who asks for a call. Code that is not for tests may do so on a condition:
   * that is its work. */
  const asksOf = once((language) => {
    const helpers = helpersIn(language);
    return asksIn({
      units: units.filter((u) => u.language === language),
      through,
      users: sureUsers,
      isForTests: (unit) => helpers.files.has(unit),
      helpers,
    });
  });
  /** By language and file. */
  const isPlain = once((key) => {
    const [language, ...rest] = key.split(' ');
    const file = rest.join(' ');
    const above = foldersAbove(file).map((dir) => {
      const own = texts.filter((t) => path.posix.dirname(t.file) === dir);
      return [dir, own.map((t) => path.posix.basename(t.file))] as const;
    });
    return plainRuns(language, new Map(above)).some((run) =>
      takes({ run, file, language })
    );
  });
  const strangers = [...texts, ...otherTests].filter(isStranger);
  const composer = once((dir) =>
    composerTest(textOf.get(path.posix.join(dir, 'composer.json')) ?? '')
  );
  /** By language and by which workflows a change of the file starts. */
  const ciOf = once((key) => {
    const [language, ...starts] = key.split(' ');
    const started = workflows.flatMap((wf, i) => {
      if ('error' in wf || starts[i] === 'always') return [wf];
      if (starts[i] === 'never') return wf.unread.length ? [wf] : [];
      const steps = wf.steps.map((s) => ({ ...s, sure: false }));
      return [{ ...wf, steps }];
    });
    return ciFor({
      language,
      workflows: started,
      otherCi,
      composer,
    });
  });
  const namesIn = once((file) => [
    ...(byFile.get(file)?.names ??
      [...(textOf.get(file) ?? '').matchAll(NAMED)].map((m) => m[1])),
  ]);
  const usersOf = once((file) =>
    reachedFrom({ graph: sureUsers, from: [file] })
  );
  const isBeside = (file: string) =>
    isTestPath(file) || isSurelyNamedEval(file);
  /** The tests and evals of one language in one folder. */
  const beside = new Map<string, Unit[]>();
  const folderOf = ({ language, file }: Unit) =>
    `${language} ${path.posix.dirname(file)}`;
  for (const u of byFile.values())
    if (isBeside(u.file)) addTo(beside, folderOf(u), u);
  /** The file of an eval, and what it uses of its folder. */
  const unitsNear = once((file) => {
    const unit = byFile.get(file)!;
    const used = [...reachedFrom({ graph: sure, from: [file] })].flatMap(
      (f) => {
        const u = byFile.get(f);
        return u?.language === unit.language && isBeside(f) ? [u] : [];
      }
    );
    return nearOf({ unit, used, beside: beside.get(folderOf(unit)) ?? [] });
  });
  const handed = once((file) =>
    whatIsHanded({ units: unitsNear(file), through, isBeside })
  );
  /** An eval with what it asks for. `python-proofs.ts` reads those in Python. */
  const askedIn = (file: string, asks: readonly AskedAt[]) => ({
    units: unitsNear(file),
    asked: asks
      .filter((a) => !isBeside(a.lead.file))
      .map(({ file, at, lead }) => ({
        file,
        at,
        name: lead.name || lead.type,
      })),
  });
  const isEval = new Set(evals);
  const isLive = once((file) =>
    asksRealModel({
      units: unitsNear(file),
      textOf: (unit) => textOf.get(fileOf(unit)) ?? '',
      handsOwn: () => handed(file) === 'its own',
    })
  );
  /** By language: whether nothing is put in the place of the model for all
   * tests. */
  const isAsIs = ({ unit }: Test) =>
    !mayReplace(unit) && !usesLibrary(unit.language, unit.lexed.uncommented);
  const isAsIsForAll = once((language) =>
    testsOf(language)
      .filter((x) => !x.holds || TEST_MAIN.test(x.unit.body))
      .every(isAsIs)
  );
  /** Whether a test surely comes to the call and hands over no client. */
  const handsNone = (p: Place, { asking }: Asks, x: Test) =>
    (comesTo(p, x) ||
      // Nobody can tell where a container takes its objects from.
      (CONTAINER.test(x.unit.lexed.code) && asking.has(x.unit.file))) &&
    handed(x.unit.file) === 'written' &&
    isAsIs(x) &&
    isAsIsForAll(x.unit.language);
  /** Tests that ask the real model for a call, and do not only show what it
   * answers. */
  const liveTests = (p: Place, asked: Asks) =>
    p.tests.filter((x) => {
      const { unit, file, holds } = x;
      const mayUse =
        file === p.touchpoint.file
          ? inFile(p, unit).length > 0
          : p.users.has(unit.file) ||
            p.maybeUsers.has(unit.file) ||
            mentions(unit, p.own);
      if (!holds || isEval.has(file) || !mayUse) return false;
      const asks = asked.asks.filter((a) => a.file === unit.file);
      const { language } = unit;
      return (
        (isLive(unit.file) || handsNone(p, asked, x)) &&
        (language === 'python' || !onlyShows(askedIn(unit.file, asks)))
      );
    });
  const evalFiles = [
    ...units
      .filter((u) => isEval.has(fileOf(u)))
      .map((unit) =>
        evalFile({
          ...unit,
          id: unit.file,
          unit,
          hidesMarks: hidesMarks(unit.language),
        })
      ),
    ...texts
      .filter((t) => t.file.endsWith('.py') && isEval.has(t.file))
      .map((t) => evalFile({ id: t.file, language: 'python', lexed: lex(t) })),
  ].map((e): EvalFile => ({
    ...e,
    isProduct: [...usersOf(e.id)].some(
      (f) => f !== e.id && !isTestPath(f) && !isSurelyNamedEval(f)
    ),
    proves:
      e.language === 'python'
        ? pythonProves(e.id, { isEval: true })
        : () => handed(e.id) !== 'its own',
    isWeak:
      e.language === 'python'
        ? pythonProves(e.id, { isEval: true, isWeak: true })
        : undefined,
  }));
  const pythonTestFiles = [...pythonLinks.keys()].filter(
    (f) => isTestPath(f) && !isEval.has(f)
  );
  return touchpoints
    .filter((t) => t.class !== 'prompt' && !isParsed(t.file))
    .flatMap((touchpoint) => {
      const { file } = touchpoint;
      const language = languageOf(file) ?? '';
      const own = byFile.get(file);
      const users = usersOf(file);
      const names = [path.posix.parse(file).name, ...namesIn(file)];
      const asks = own && asksOf(language)(touchpoint);
      const at = {
        touchpoint,
        users,
        maybeUsers: reachedFrom({ graph: maybeUsers, from: [file] }),
      };
      const evalOne = (live: () => readonly string[]) =>
        evalVerdict({
          ...at,
          own,
          evals,
          live,
          code: evalFiles.filter((e) => e.language === language),
          asks: (e) => !asks || asks.asking.has(e.id),
          does: (e) =>
            asks && language !== 'python'
              ? doneIn(askedIn(e.id, asks.asks))
              : 'judges',
          startsUse: ({ id, top, isScript }) =>
            isScript ||
            [id, ...(links.get(id) ?? []).filter((f) => users.has(f))].some(
              (f) => namesIn(f).some((name) => top.has(name))
            ),
          mayBelong: (f) => mayBeEval({ file: f, text: textOf.get(f), names }),
        });
      if (!own)
        return [
          evalOne(() =>
            pythonTestFiles.filter(
              (f) =>
                users.has(f) && pythonProves(f, { isLive: true })(touchpoint)
            )
          ),
        ];
      const starts = workflows.map((wf) => runsOn(wf, file));
      const place: Place = {
        ...at,
        own,
        coming: asks!.coming,
        getsNothingAt: asks!.getsNothingAt,
        endsBefore: asks!.endsBefore,
        helpers: helpersIn(language),
        tests: testsOf(language),
        unread: unread.filter((f) => languageOf(f) === language),
        strangers: strangers
          .filter((s) => languageOf(s.file) !== language)
          .map((s) => s.file),
        ci: ciOf([language, ...starts].join(' ')),
        takes,
        isPlain: (f) => isPlain(`${language} ${f}`),
      };
      const live = () => liveTests(place, asks!).map((x) => x.file);
      return [...testVerdicts(place), evalOne(live)];
    });
}

/** The checks that were found, as the graph holds them. */
export const controlsOf = (verdicts: readonly Verdict[]): Control[] =>
  verdicts
    .filter((v) => v.state === 'present' && v.rung.startsWith('CL-'))
    .map((v) => ({
      id: `${v.rung}:${v.evidence[0]}:${v.touchpointId}`,
      rung: v.rung,
      // The proof of a check in the code is a line of the file.
      file: v.evidence[0].replace(/:\d+$/, ''),
      evidence: v.evidence.join(', '),
      attachedTo: [v.touchpointId],
    }));
/** What is missing, or cannot be told. */
export const notesOf = (verdicts: readonly Verdict[]): Note[] =>
  verdicts.flatMap(({ state, ...v }) =>
    state === 'present' ? [] : [{ ...v, state }]
  );
