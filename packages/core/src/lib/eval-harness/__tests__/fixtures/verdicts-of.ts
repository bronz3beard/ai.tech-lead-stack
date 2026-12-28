import { parseWorkflow } from '../../detect-gates';
import { detectUnparsed } from '../../detect-rules';
import { evalEvidence } from '../../language-checks';
import { languageVerdicts } from '../../language-verdicts';
import type { Files } from './graph-of';

export const WF = 'ci.yml';
/** A workflow with one step per command; `on` is its trigger. */
export const ciText = (runs: readonly string[], on = 'pull_request') =>
  `on: ${on}\njobs:\n  t:\n    steps:\n${runs
    .map((r) => `      - run: ${JSON.stringify(r)}\n`)
    .join('')}`;

/** What is said about the one AI call in `file`: each check → its state and
 * the files behind it. */
export function verdictsOf({
  files,
  file,
  ci = ciText([]),
  ...more
}: {
  files: Files;
  file: string;
  ci?: string;
  unread?: string[];
  otherTests?: { file: string; text: string }[];
} & Partial<
  Pick<Parameters<typeof languageVerdicts>[0], 'pythonLinks' | 'pythonProves'>
>): Record<string, string> {
  const texts = Object.entries(files).map(([f, text]) => ({ file: f, text }));
  const { touchpoints } = detectUnparsed({ file, text: files[file] });
  if (touchpoints.length !== 1)
    throw new Error(`${file}: ${touchpoints.length} places`);
  const verdicts = languageVerdicts({
    touchpoints,
    texts,
    evals: evalEvidence({ files: Object.keys(files), texts }),
    workflows: [parseWorkflow({ file: WF, text: ci })],
    otherCi: [],
    ...more,
  });
  return Object.fromEntries(
    verdicts.map((v) => [v.rung, [v.state, ...v.evidence].join(' ')])
  );
}
