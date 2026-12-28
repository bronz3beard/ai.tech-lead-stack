/**
 * The checks around AI calls in the languages that are not parsed. The script
 * cannot follow every test there, but it can prove that a check is missing:
 * nothing in the repository is named an eval or names a tool that runs them, no
 * file holds how a judge was measured, or no pull request runs the language's
 * tests. Anything else stays unknown, with the files to open. Pure.
 */
import path from 'node:path';

import { EVAL_KEY } from './eval-runs';
import type { Workflow } from './detect-gates';
import type { Touchpoint } from './inventory-schema';
import { languageOf } from './language-links';
import { lex } from './lex';
import { type Note, unknownNote } from './note';
import type { Manifest } from './package-scripts';
import { bareCommand, commandsOf, isHarmless } from './python-ci';
import { isParsed } from './required-controls';
import { isTestPath } from './walk';

interface Text {
  file: string;
  text: string;
}

/** How many files a note names. */
const MAX_NAMED = 3;

/** Tools that run evals, by the names they have in code, settings and files. */
const EVAL_TOOLS =
  /\b(?:promptfoo|deepeval|ragas\b|braintrust|langsmith|inspect_ai|autoevals|trulens|evalite|giskard|phoenix\.evals|Extensions\.AI\.Evaluation)/i;
const EVAL_WORDS = new Set(['eval', 'evals', 'evaluation', 'evaluations']);
/** `evals/a.json`, `eval_ask.py`, `AnswerEval.java`, `run-evals.sh`. */
const isNamedEval = (file: string) =>
  EVAL_TOOLS.test(file) ||
  (file.match(/[A-Z]+(?![a-z])|[A-Z]?[a-z]+/g) ?? []).some((word) =>
    EVAL_WORDS.has(word.toLowerCase())
  );
/** Text for an agent, such as `.claude/commands/eval-harness.md`. */
const isAgentText = (file: string) => /^\.[^/]+\/.*\.mdc?$/.test(file);

/** What may be an eval, sorted: files by name, package scripts by their key,
 * and files that name an eval tool outside a comment. */
export function evalEvidence({
  files,
  texts,
  settings = [],
  manifests = [],
}: {
  /** Every file of the repository. */
  files: readonly string[];
  /** Code. */
  texts: readonly Text[];
  /** What is no code, such as the commands of a workflow. */
  settings?: readonly Text[];
  manifests?: readonly Manifest[];
}): string[] {
  const found = [
    ...files.filter((f) => isNamedEval(f) && !isAgentText(f)),
    ...texts
      .filter((t) => EVAL_TOOLS.test(t.text))
      .filter((t) => EVAL_TOOLS.test(lex(t).uncommented))
      .map((t) => t.file),
    ...settings.filter((t) => EVAL_TOOLS.test(t.text)).map((t) => t.file),
    ...manifests
      .filter(({ scripts }) =>
        Object.entries(scripts).some(
          ([key, text]) => EVAL_KEY.test(key) || EVAL_TOOLS.test(text)
        )
      )
      .map((m) => path.posix.join(m.dir, 'package.json')),
  ];
  return [...new Set(found)].sort();
}

/** The commands that run a language's tests, by its id in `stack.ts`. */
const TEST_COMMANDS: Readonly<Record<string, RegExp>> = {
  go: /^go test\b/,
  rust: /^cargo (?:test|nextest)\b/,
  jvm: /^(?:mvn|\.\/mvnw|gradle|\.\/gradlew|sbt) (?:.* )?(?:test|check|build|verify|package|install)\b/,
  dotnet: /^dotnet test\b/,
  ruby: /^(?:bundle exec |bin\/)?(?:rspec|(?:rake|rails) (?:test|spec)|ruby -Itest)\b/,
  php: /^(?:php )?(?:\.?\/?vendor\/bin\/)?(?:phpunit|pest)\b|^composer (?:run )?test\b|^php artisan test\b/,
  swift: /^swift test\b|^xcodebuild (?:.* )?test\b/,
  dart: /^(?:dart|flutter) test\b/,
  elixir: /^mix test\b/,
};
/** Commands of these languages, and text tools, that run no test. */
const NO_TESTS =
  /^(?:grep|sort|head|tail|tee|jq|wc|sed|cut|uniq|diff|go (?:build|vet|mod|fmt|install|version|env)|gofmt|golangci-lint|staticcheck|cargo (?:build|check|fmt|clippy|doc|fetch|install)|rustup|(?:mvn|\.\/mvnw|gradle|\.\/gradlew)(?: -\S+)*(?: (?:clean|compile|classes|assemble|dependencies))+$|dotnet (?:restore|build|format|tool)|(?:bundle exec )?(?:rubocop|brakeman)|bundle (?:install|config)|gem install|composer (?:install|validate|audit)|(?:\.?\/?vendor\/bin\/)?(?:phpstan|pint|php-cs-fixer)|swift (?:build|--version)|swiftlint|(?:dart|flutter) (?:pub|analyze|format|--version)|mix (?:deps\.get|compile|format|credo|local\.hex|local\.rebar))(?![\w-])/;
const PYTHON_TESTS = /^(?:python[\d.]* -m )?(?:pytest|unittest)\b/;
/** They test a running program, in whatever language it is written. */
const FROM_OUTSIDE = /^(?:playwright|cypress)\b/;

/** What a command does for the tests of `language`. */
const commandReader = (language: string) => (command: string) => {
  const c = bareCommand(command);
  if (c === '') return 'other';
  if (c === null) return 'unknown';
  if (TEST_COMMANDS[language].test(c)) return 'tests';
  return !FROM_OUTSIDE.test(c) &&
    (isHarmless(c) ||
      NO_TESTS.test(c) ||
      [PYTHON_TESTS, ...Object.values(TEST_COMMANDS)].some((t) => t.test(c)))
    ? 'other'
    : 'unknown';
};

/** The CI files that may run the tests of `language` on a pull request; when
 * there is none, it is certain that no pull request runs them. */
export function mayRunTests({
  language,
  hasTests,
  workflows,
  otherCi,
}: {
  language: string;
  /** With no test, the language's own test command has nothing to run. */
  hasTests: boolean;
  workflows: readonly Workflow[];
  /** CI files that are not read. */
  otherCi: readonly string[];
}): string[] {
  const read = commandReader(language);
  const mayRun = (wf: Workflow) => {
    if ('error' in wf || wf.unread.length > 0) return true;
    return (
      wf.pullRequest &&
      wf.steps
        .flatMap(({ run }) => commandsOf({ text: run, read }))
        .some((c) => c.kind === 'unknown' || (c.kind === 'tests' && hasTests))
    );
  };
  return [...otherCi, ...workflows.filter(mayRun).map((wf) => wf.file)];
}

/** What marks a test in the code, for files whose name does not say it. */
const TEST_MARKS: Readonly<Record<string, RegExp>> = {
  go: /^func (?:Test|Fuzz|Example)\w*\(/m,
  jvm: /@(?:\w+\.)*(?:Test|ParameterizedTest|RepeatedTest|TestFactory)\b|\bextends\s+(?:TestCase|\w*(?:Suite|Spec))\b/,
  dotnet: /\[<?\s*(?:\w+\.)*(?:Fact|Theory|Test|TestCase|TestMethod)\s*[\](,>]/,
  ruby: /^[ \t]*(?:(?:it|specify|test)[ \t(]|def test_)/m,
  php: /\bfunction\s+test\w*\s*\(|#\[\s*Test\b|^[ \t]*(?:it|test)\s*\(/m,
  swift: /\bfunc\s+test\w*\s*\(|@Test\b/,
  dart: /(?<![\w.])(?:test|testWidgets)\s*\(/,
  elixir: /^[ \t]*(?:test|property)[ \t]+"/m,
};

/** The languages with a test in these files. Rust always counts: it keeps tests
 * inside the code file. */
export const testedLanguages = (texts: readonly Text[]) =>
  new Set([
    'rust',
    ...texts.flatMap((t) => {
      const language = languageOf(t.file) ?? '';
      const isTest =
        isTestPath(t.file) || TEST_MARKS[language]?.test(lex(t).code);
      return isTest ? [language] : [];
    }),
  ]);

/** What is known about the checks of each AI call that is not in a parsed
 * file: `absent`, or `unknown` with the files that may hold the check. */
export function languageNotes({
  touchpoints,
  evals,
  judges,
  gates,
}: {
  touchpoints: readonly Pick<Touchpoint, 'id' | 'file' | 'class'>[];
  /** From `evalEvidence`. */
  evals: readonly string[];
  /** The calibration file, the only proof of a judge, when it is there. */
  judges: readonly string[];
  /** From `mayRunTests`, for each language it knows. */
  gates: (language: string) => readonly string[];
}): Note[] {
  return touchpoints
    .filter((t) => t.class !== 'prompt' && !isParsed(t.file))
    .flatMap((t) => {
      const language = languageOf(t.file) ?? '';
      const note = (rung: string, evidence: readonly string[]): Note[] =>
        evidence.length === 0
          ? [{ touchpointId: t.id, rung, state: 'absent', evidence: [] }]
          : unknownNote({
              touchpointId: t.id,
              rung,
              evidence: evidence.slice(0, MAX_NAMED),
            });
      return [
        ...note('CL-EVAL', evals),
        ...note('CL-JUDGE', judges),
        // Python follows its imports instead: see `python-tests.ts`.
        ...(TEST_COMMANDS[language] ? note('CL-GATE', gates(language)) : []),
      ];
    });
}
