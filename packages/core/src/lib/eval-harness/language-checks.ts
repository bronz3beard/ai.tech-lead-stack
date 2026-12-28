/**
 * The checks around AI calls in the languages that are not parsed. The script
 * cannot follow every test there, but it can prove that a check is missing:
 * nothing in the repository is named an eval or names a tool that runs them, or
 * no file holds how a judge was measured. Anything else stays unknown, with the
 * files to open. Pure.
 */
import path from 'node:path';

import { EVAL_KEY } from './eval-runs';
import type { Touchpoint } from './inventory-schema';
import { lex } from './lex';
import { type Note, unknownNote } from './note';
import type { Manifest } from './package-scripts';
import { isParsed } from './required-controls';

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

/** What is known about the checks of each AI call that is not in a parsed
 * file: `absent`, or `unknown` with the files that may hold the check. */
export function languageNotes({
  touchpoints,
  evals,
  judges,
}: {
  touchpoints: readonly Pick<Touchpoint, 'id' | 'file' | 'class'>[];
  /** From `evalEvidence`. */
  evals: readonly string[];
  /** The calibration file, the only proof of a judge, when it is there. */
  judges: readonly string[];
}): Note[] {
  return touchpoints
    .filter((t) => t.class !== 'prompt' && !isParsed(t.file))
    .flatMap((t) => {
      const note = (rung: string, evidence: readonly string[]): Note[] =>
        evidence.length === 0
          ? [{ touchpointId: t.id, rung, state: 'absent', evidence: [] }]
          : unknownNote({
              touchpointId: t.id,
              rung,
              evidence: evidence.slice(0, MAX_NAMED),
            });
      return [...note('CL-EVAL', evals), ...note('CL-JUDGE', judges)];
    });
}
