/**
 * What the languages that are not parsed can prove without following their
 * code: that nothing in the repository is named an eval or names a tool that
 * runs them, that no file holds how a judge was measured, and what a pull
 * request does for a language's tests. Anything else stays unknown, with the
 * files to open. Pure.
 */
import path from 'node:path';

import { EVAL_KEY } from './eval-runs';
import type { Workflow } from './detect-gates';
import { DOTNET_MARK } from './dotnet-marks';
import type { Touchpoint } from './inventory-schema';
import type { CalibrationRecord } from './judge-calibration';
import { lex } from './lex';
import { isUnwritten } from './not-written';
import type { Note } from './note';
import type { Manifest } from './package-scripts';
import { bareCommand, commandsOf, isHarmless } from './python-ci';
import { isAllOpen } from './python-open';
import { isParsed } from './required-controls';

interface Text {
  file: string;
  text: string;
}

/** How many files a verdict names. */
export const MAX_NAMED = 3;

/** Tools that run evals, by the names they have in code, settings and files. */
export const EVAL_TOOLS =
  /\b(?:promptfoo|deepeval|ragas\b|braintrust|langsmith|inspect_ai|autoevals|trulens|evalite|giskard|phoenix\.evals|Extensions\.AI\.Evaluation)/i;
const EVAL_WORDS = new Set(['eval', 'evals']);
/** Words that products use too: an evaluation of an employee, a rule. */
const MAYBE_EVAL_WORDS = new Set(
  'evaluation evaluations evaluate evaluator evaluators'.split(' ')
);
const hasWord = (file: string, words: ReadonlySet<string>) =>
  (file.match(/[A-Z]+(?![a-z])|[A-Z]?[a-z]+/g) ?? []).some((word) =>
    words.has(word.toLowerCase())
  );
/** `evals/a.json`, `eval_ask.py`, `AnswerEval.java`, `run-evals.sh`. */
export const isSurelyNamedEval = (file: string) => hasWord(file, EVAL_WORDS);
/** The same, or a name that may mean an eval: `evaluate.py`. */
export const isNamedEval = (file: string) =>
  EVAL_TOOLS.test(file) ||
  isSurelyNamedEval(file) ||
  hasWord(file, MAYBE_EVAL_WORDS);
/** Text for an agent, such as `.claude/commands/eval-harness.md`. */
const isAgentText = (file: string) => /^\.[^/]+\/.*\.mdc?$/.test(file);

/** The files that a person still has to write, so they are not there yet. A
 * Python file with a written case beside an open one is there. */
export const openFiles = (texts: readonly Text[]): ReadonlySet<string> =>
  new Set(
    texts
      .filter((t) => isUnwritten(t.text))
      .filter(
        (t) => !t.file.endsWith('.py') || isAllOpen({ ...t, lexed: lex(t) })
      )
      .map((t) => t.file)
  );

/** The scripts of a package that are named an eval or name a tool for it. */
const evalScripts = ({ scripts }: Manifest) =>
  Object.entries(scripts)
    .filter(([key, text]) => EVAL_KEY.test(key) || EVAL_TOOLS.test(text))
    .map(([, text]) => text);
const packageFile = (m: Manifest) => path.posix.join(m.dir, 'package.json');

/** `node evals/judge.mts`, with nothing else that it runs or loads. */
const ONE_PROGRAM = /^(?:[@\w-]+ )*([\w./-]+)$/;

/** What is there for a judge with a record: its program, its labels, the files
 * that it names, and a package whose only script for evals runs it. It says
 * how good the answers are, not that an eval runs the call. A judge that starts
 * or asks the program is found by `evalDoubts`, and only one in TypeScript is
 * followed there. */
function ofJudges({
  records,
  texts,
  manifests,
}: {
  records: readonly CalibrationRecord[];
  texts: readonly Text[];
  manifests: readonly Manifest[];
}): (file: string) => boolean {
  const own = records.filter((r) => isParsed(r.judgeFile));
  const judges = new Set(own.map((r) => r.judgeFile));
  const said = texts.filter((t) => judges.has(t.file)).map((t) => t.text);
  const runsJudge = (m: Manifest) =>
    evalScripts(m).every((text) => {
      const program = ONE_PROGRAM.exec(text.trim())?.[1];
      return !!program && judges.has(path.posix.join(m.dir, program));
    });
  const theirs = new Set([
    ...judges,
    ...own.map((r) => r.labelsFile),
    ...manifests.filter(runsJudge).map(packageFile),
  ]);
  return (file) => theirs.has(file) || said.some((text) => text.includes(file));
}

/** What may be an eval, sorted: files by name, package scripts by their key,
 * and files that name an eval tool outside a comment. One that is not written
 * yet is none. */
export function evalEvidence({
  files,
  texts,
  settings = [],
  manifests = [],
  records = [],
}: {
  /** Every file of the repository. */
  files: readonly string[];
  /** Code. */
  texts: readonly Text[];
  /** What is no code, such as the commands of a workflow. */
  settings?: readonly Text[];
  manifests?: readonly Manifest[];
  /** How the judges were measured. */
  records?: readonly CalibrationRecord[];
}): string[] {
  const found = [
    ...files.filter((f) => isNamedEval(f) && !isAgentText(f)),
    ...texts
      .filter((t) => EVAL_TOOLS.test(t.text))
      .filter((t) => EVAL_TOOLS.test(lex(t).uncommented))
      .map((t) => t.file),
    ...settings.filter((t) => EVAL_TOOLS.test(t.text)).map((t) => t.file),
    ...manifests.filter((m) => evalScripts(m).length > 0).map(packageFile),
  ];
  const open = openFiles(texts);
  const isOfJudge = ofJudges({ records, texts, manifests });
  return [...new Set(found)]
    .filter((f) => !open.has(f) && !isOfJudge(f))
    .sort();
}

/** The commands that run a language's tests, by its id in `stack.ts`. */
const TEST_COMMANDS: Readonly<Record<string, RegExp>> = {
  go: /^go test\b/,
  rust: /^cargo (?:test|nextest)\b/,
  jvm: /^(?:mvn|\.\/mvnw|gradle|\.\/gradlew|sbt) (?:.* )?(?:test|check|build|verify|package|install)\b/,
  dotnet: /^dotnet test\b/,
  ruby: /^(?:bundle exec |bin\/)?(?:rspec|(?:rake|rails) (?:db:[\w:]+ )*(?:test|spec)|ruby -Itest)\b/,
  php: /^(?:php )?(?:\.?\/?vendor\/bin\/)?(?:phpunit|pest)\b|^composer (?:run(?:-script)? )?test\b|^php artisan test\b/,
  swift: /^swift test\b|^xcodebuild (?:.* )?test\b/,
  dart: /^(?:dart|flutter) (?:pub run )?test\b/,
  elixir: /^mix test\b/,
};
/** Commands of these languages, and text tools, that run no test. */
const NO_TESTS =
  /^(?:grep|sort|head|tail|tee|jq|wc|sed|cut|uniq|diff|go (?:build|vet|mod|fmt|install|version|env)|gofmt|golangci-lint|staticcheck|cargo (?:build|check|fmt|clippy|doc|fetch|install)|rustup (?:component|toolchain|target|default|update|show|set|override)|(?:mvn|\.\/mvnw|gradle|\.\/gradlew)(?: -\S+)*(?: (?:clean|compile|classes|assemble|dependencies))+$|dotnet (?:restore|build|format|tool (?:restore|install|update|list))|(?:bundle exec )?(?:rubocop|brakeman)|bundle (?:install|config)|gem install|composer (?:install|validate|audit)|(?:\.?\/?vendor\/bin\/)?(?:phpstan|pint|php-cs-fixer)|swift (?:build|--version)|swiftlint|(?:dart|flutter) (?:pub (?:get|upgrade|outdated|downgrade|add|remove|deps|global activate)|analyze|format|--version)|mix (?:deps\.get|compile|format|credo|local\.hex|local\.rebar))(?![\w-])/;
/** Test tools of Python and TypeScript. */
const OTHER_TESTS =
  /^(?:(?:python[\d.]* -m )?(?:pytest|unittest)|jest|vitest|node --test)\b/;
/** They test a running program, in whatever language it is written. */
const FROM_OUTSIDE = /^(?:playwright|cypress)\b/;

/** A command that runs all tests of a folder, unless something in it may leave
 * some out: only the options and words listed here surely do not. */
interface Tool {
  is: RegExp;
  /** Without a value, or with one after `=`. */
  flags: ReadonlySet<string>;
  /** Followed by a value, which may be the next word. */
  values: ReadonlySet<string>;
  /** A word without which it is not a run of all tests. */
  needs?: RegExp;
  /** The files it takes tests from, seen from its folder. */
  takes: RegExp;
}
const tool = ({
  flags,
  values = '',
  ...rest
}: Pick<Tool, 'is' | 'needs' | 'takes'> & {
  flags: string;
  values?: string;
}): Tool => ({
  ...rest,
  flags: new Set(flags.split(' ')),
  values: new Set(values.split(' ')),
});
const TOOLS: Readonly<Record<string, readonly Tool[]>> = {
  go: [
    tool({
      is: /^go test(?= |$)/,
      needs: /^\.\/\.\.\.$/,
      flags: '-v -race -cover -failfast -json -short -trimpath',
      values:
        '-timeout -count -coverprofile -covermode -coverpkg -p -parallel -shuffle -tags -vet -mod -cpu',
      takes: /^(?!(?:.*\/)?(?:testdata|vendor|[._][^/]*)\/).*_test\.go$/,
    }),
  ],
  rust: [
    tool({
      is: /^cargo (?:test|nextest run)(?= |$)/,
      flags:
        '--all-features --workspace --all --locked --frozen --offline --release -v --verbose -q --quiet --no-fail-fast --all-targets --tests -- --nocapture --show-output --include-ignored',
      values:
        '--features -F -j --jobs --profile --target --color --test-threads',
      takes: /^(?:.*\/)?(?:src\/.+|tests\/[^/]+)\.rs$/,
    }),
  ],
  jvm: [
    tool({
      is: /^(?:mvn|\.\/mvnw)(?= |$)/,
      needs: /^(?:test|package|verify|install)$/,
      flags:
        'clean -B --batch-mode -ntp --no-transfer-progress -q --quiet -e --errors -U --update-snapshots -V --show-version -fae --fail-at-end',
      values: '-T --threads',
      takes:
        /^(?:.*\/)?src\/test\/(?:.*\/)?(?:Test[^/]*|[^/]*(?:Test|Tests|TestCase))\.\w+$/,
    }),
    tool({
      is: /^(?:gradle|\.\/gradlew)(?= |$)/,
      needs: /^(?:test|check|build)$/,
      flags:
        'clean --no-daemon --stacktrace --info --debug --quiet --parallel --build-cache --configuration-cache --scan --continue',
      values: '--warning-mode --console --max-workers',
      takes: /^(?:.*\/)?src\/test\/.+$/,
    }),
    tool({
      is: /^sbt(?= |$)/,
      needs: /^test$/,
      flags: 'clean compile',
      takes: /^(?:.*\/)?src\/test\/.+$/,
    }),
  ],
  dotnet: [
    tool({
      is: /^dotnet test(?: [\w./\\-]+\.(?:slnx?|\w{2}proj))?(?= |$)/,
      flags: '--no-restore --no-build --nologo --blame',
      values:
        '-c --configuration -v --verbosity --logger -l --collect --results-directory',
      takes: /\.(?:cs|fs|vb)$/,
    }),
  ],
  ruby: [
    tool({
      is: /^(?:bundle exec |bin\/)?rspec(?= |$)/,
      flags: '--color --fail-fast --backtrace --profile',
      values: '--format -f --order --seed --require -r --out -o',
      takes: /^spec\/(?:.*\/)?[^/]+_spec\.rb$/,
    }),
    tool({
      is: /^(?:bundle exec |bin\/)?rails (?:test|(?:db:[\w:]+ )+test(?: test:system)?)(?= |$)/,
      flags: '-v --verbose -b --backtrace -f --fail-fast',
      values: '--seed -s',
      takes: /^test\/(?!(?:system|dummy|fixtures)\/)(?:.*\/)?[^/]+_test\.rb$/,
    }),
  ],
  php: [
    tool({
      is: /^(?:(?:php )?(?:\.?\/?vendor\/bin\/)?(?:phpunit|pest)|php artisan test)(?: (?:\.\/)?\w[\w/-]*)?(?= |$)/,
      flags:
        '--colors --testdox --no-coverage --coverage --coverage-text --stop-on-failure --no-progress --no-interaction --parallel --compact --fail-on-warning --fail-on-risky --display-warnings --display-deprecations',
      values:
        '--coverage-clover --coverage-html --coverage-xml --log-junit --min',
      takes: /^tests?\/(?:.*\/)?[^/]+Test\.php$/,
    }),
  ],
  swift: [
    tool({
      is: /^swift test(?= |$)/,
      flags: '--parallel -v --verbose --enable-code-coverage',
      values: '-c --configuration',
      takes: /^Tests\/.+\.swift$/,
    }),
  ],
  dart: [
    tool({
      is: /^(?:dart|flutter) (?:pub run )?test(?= |$)/,
      flags: '--coverage --no-pub --chain-stack-traces',
      values: '--reporter -r --concurrency -j',
      takes: /^test\/(?:.*\/)?[^/]+_test\.dart$/,
    }),
  ],
  elixir: [
    tool({
      is: /^mix test(?= |$)/,
      flags:
        '--cover --trace --color --warnings-as-errors --raise --force --no-start',
      values: '--max-failures --slowest --seed --formatter --include',
      takes: /^test\/(?:.*\/)?[^/]+_test\.exs$/,
    }),
  ],
};
/** Settings before a command that leave no test out; `GOFLAGS` may. */
const KNOWN_ENV =
  /^\s*(?:(?:CI|CGO_ENABLED|RAILS_ENV|RACK_ENV|APP_ENV|MIX_ENV|RUST_BACKTRACE|CARGO_TERM_COLOR)=\S*\s+)*(?!\s|\w+=)/;
/** `dotnet test --filter "kind!=eval"` runs all tests but the slow evals,
 * `mvn test --file pom.xml` names the file that Maven reads anyway, and these
 * properties of .NET only say how to build and what to measure. */
const LEAVES_NONE_OUT =
  / (?:--filter (["']?)kind!=eval\1|(?:--file|-f)[ =](?:\.\/)?pom\.xml|["']?[/-]p(?:roperty)?:(?:CollectCoverage|Coverlet\w{1,30}|Threshold\w{0,30}|Configuration|ContinuousIntegrationBuild|TreatWarningsAsErrors|UseSourceLink|Version)=[\w.,%\\"'/-]*)(?=\s|$)/g;
/** A line that runs the `test` script of `composer.json`. */
const COMPOSER_TEST = /^[ \t]*composer (?:run(?:-script)? )?test[ \t]*$/m;

/** The commands of the `test` script of a `composer.json`, which ends at the
 * first that fails; '' when they cannot be told. */
export function composerTest(text: string): string {
  let test: unknown;
  try {
    test = JSON.parse(text).scripts.test;
  } catch {
    return '';
  }
  const line = [test].flat().join(' && ').replace(/@php /g, 'php ');
  // After a `;` the shell goes on, and a failed test is lost.
  return /[;\n]/.test(line) || line.length > 2_000 ? '' : line;
}

/** The tool of a bare command that runs all tests. */
function wholeRun(command: string, tools: readonly Tool[]): Tool | undefined {
  const found = tools.find((t) => t.is.test(command));
  if (!found) return undefined;
  const { is, flags, values, needs } = found;
  const args = command.replace(is, '').split(' ').slice(1);
  let isWhole = needs === undefined;
  for (let i = 0; i < args.length; i++) {
    // `--collect:TEXT` and `--collect=TEXT` are the same option.
    const name = /^-[^=:]*/.exec(args[i])?.[0] ?? args[i];
    if (values.has(args[i])) i++;
    else if (needs?.test(args[i])) isWhole = true;
    else if (!flags.has(name) && !values.has(name)) return undefined;
  }
  return isWhole ? found : undefined;
}

/** The plain commands that run all tests of a project, each with the settings
 * that stand in the folder it runs in. */
const PLAIN: Readonly<Record<string, readonly [string, RegExp?][]>> = {
  go: [['go test ./...', /^go\.mod$/]],
  rust: [['cargo test', /^Cargo\.toml$/]],
  jvm: [
    ['mvn test', /^pom\.xml$/],
    ['gradle test', /^build\.gradle(?:\.kts)?$/],
    ['sbt test', /^build\.sbt$/],
  ],
  dotnet: [['dotnet test']],
  ruby: [['rspec'], ['rails test']],
  php: [
    ['phpunit', /^phpunit\.xml(?:\.dist)?$/],
    ['phpunit tests'],
    ['phpunit test'],
  ],
  swift: [['swift test', /^Package\.swift$/]],
  dart: [['dart test']],
  elixir: [['mix test']],
};
/** Two tools that no step is read for: Minitest also takes `test_ask.rb`, and
 * Xcode takes `AppTests/AskTests.swift`. */
const MORE_PLAIN: Readonly<
  Record<string, Pick<PlainRun, 'command' | 'takes'>>
> = {
  ruby: {
    command: 'minitest',
    takes: /^test\/(?!(?:system|dummy|fixtures)\/)(?:.*\/)?test_[^/]+\.rb$/,
  },
  swift: {
    command: 'xcodebuild test',
    takes: /^(?:.*\/)?[^/]*Tests\/.+\.swift$/,
  },
};
export type PlainRun = Omit<Ci['whole'][number], 'workflow'>;

/** What a person may type to run all tests, in the folders above a test. Where
 * a tool has its settings in one, only that tool counts, and only there. */
export function plainRuns(
  language: string,
  /** The names of the files in each folder. */
  above: ReadonlyMap<string, readonly string[]>
): PlainRun[] {
  const runs = [...above].flatMap(([dir, names]) =>
    (PLAIN[language] ?? []).flatMap(([command, settings]) => {
      const whole = wholeRun(command, TOOLS[language] ?? []);
      const isSet = !!settings && names.some((name) => settings.test(name));
      return whole ? [{ dir, command, takes: whole.takes, isSet }] : [];
    })
  );
  const set = runs.filter((r) => r.isSet);
  const more = MORE_PLAIN[language];
  if (set.length > 0) return set;
  return more
    ? [...runs, ...[...above.keys()].map((dir) => ({ dir, ...more }))]
    : runs;
}

/** What a command does for the tests of `language`: run them all (the tool),
 * maybe run some, run those of another language, nothing, or it cannot be
 * told. */
const commandReader =
  (language: string) =>
  (
    command: string,
    moved: boolean
  ):
    | { command: string; takes: RegExp }
    | 'some'
    | 'foreign'
    | 'other'
    | 'unknown' => {
    const c = bareCommand(command)?.replace(/^rustup run \S+ /, '') ?? null;
    if (c === '') return 'other';
    if (c === null || !TEST_COMMANDS[language]) return 'unknown';
    if (TEST_COMMANDS[language].test(c)) {
      const whole = wholeRun(c, TOOLS[language] ?? []);
      return whole && !moved && KNOWN_ENV.test(command)
        ? { command: c, takes: whole.takes }
        : 'some';
    }
    if ([OTHER_TESTS, ...Object.values(TEST_COMMANDS)].some((t) => t.test(c)))
      return 'foreign';
    return !FROM_OUTSIDE.test(c) && (isHarmless(c) || NO_TESTS.test(c))
      ? 'other'
      : 'unknown';
  };

/** What CI does for the tests of a language on a pull request. */
export interface Ci {
  /** Files that hold a step nobody can read here. */
  unclear: string[];
  /** Workflows that may run some of the tests, or may ignore a failure. */
  some: string[];
  /** Workflows that run tests of another language. */
  foreign: string[];
  /** Steps that surely run all tests of a folder, and fail with them. */
  whole: { workflow: Workflow; dir: string; command: string; takes: RegExp }[];
}

export function ciFor({
  language,
  workflows,
  otherCi,
  composer = () => '',
}: {
  language: string;
  workflows: readonly Workflow[];
  /** CI files that are not read. */
  otherCi: readonly string[];
  /** From `composerTest`, for a folder. */
  composer?: (dir: string) => string;
}): Ci {
  const read = commandReader(language);
  const unclear = new Set(otherCi);
  const some = new Set<string>();
  const foreign = new Set<string>();
  const whole: Ci['whole'] = [];
  for (const workflow of workflows) {
    const { file } = workflow;
    if ('error' in workflow || workflow.unread.length > 0) unclear.add(file);
    if ('error' in workflow || !workflow.pullRequest) continue;
    for (const { run, dir, sure } of workflow.steps)
      for (const { kind, counts } of commandsOf({
        // `exec` alone ends the shell, so it would not count.
        text: run
          .replace(LEAVES_NONE_OUT, '')
          .replace(/\bbundle exec /g, '')
          .replace(COMPOSER_TEST, (line) => composer(dir) || line),
        read,
      }))
        if (kind === 'unknown') unclear.add(file);
        else if (kind === 'foreign') foreign.add(file);
        else if (typeof kind === 'object' && counts && sure)
          whole.push({ workflow, dir, ...kind });
        else if (kind !== 'other') some.add(file);
  }
  return {
    unclear: [...unclear],
    some: [...some],
    foreign: [...foreign],
    whole,
  };
}

/** What marks a test in the code, for files whose name does not say it. */
export const TEST_MARKS: Readonly<Record<string, RegExp>> = {
  go: /^func (?:Test|Fuzz|Example)\w*\(/m,
  // The last one is Kotest: `class AskTest : FunSpec({ test("asks") { … } })`.
  jvm: /@(?:\w+\.)*(?:Test|ParameterizedTest|RepeatedTest|TestFactory)\b|\bextends\s+(?:TestCase|\w*(?:Suite|Spec))\b|^(?=[\s\S]*?:\s{0,9}(?:Fun|Describe|Behavior|Should|Feature|Expect)Spec\()[\s\S]*?\b(?:test|it|[tT]hen|should|scenario|expect)\(/,
  dotnet: DOTNET_MARK,
  ruby: /^[ \t]*(?:(?:it|specify|test)[ \t(]|def test_)/m,
  php: /\bfunction\s+test\w*\s*\(|#\[\s*Test\b|^[ \t]*(?:it|test)\s*\(/m,
  swift: /\bfunc\s+test\w*\s*\(|@Test\b/,
  dart: /(?<![\w.])(?:test|testWidgets)\s*\(/,
  // `for {question, want} <- cases do test question do …`
  elixir: /^[ \t]*(?:test|property)[ \t]+(?:"|\w+[ \t]+do\b)/m,
  python: /^[ \t]*(?:async[ \t]+)?def test_\w*\(/m,
};

/** `CL-JUDGE` of each AI call that is not in a parsed file: absent, or
 * unknown with the files that may hold how a judge was measured. */
export function judgeNotes({
  touchpoints,
  judges,
}: {
  touchpoints: readonly Pick<Touchpoint, 'id' | 'file' | 'class'>[];
  /** The calibration file, the only proof of a judge, when it is there. */
  judges: string[];
}): Note[] {
  return touchpoints
    .filter((t) => t.class !== 'prompt' && !isParsed(t.file))
    .map((t) => ({
      touchpointId: t.id,
      rung: 'CL-JUDGE',
      state: judges.length ? 'unknown' : 'absent',
      evidence: judges,
    }));
}
