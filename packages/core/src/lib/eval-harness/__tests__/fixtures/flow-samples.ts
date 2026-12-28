import { readFileSync } from 'node:fs';
import path from 'node:path';

import { detectUnparsed } from '../../detect-rules';
import { type FlowQuery, flowOf, type SourceFile } from '../../language-flow';

const CHECKS = {
  limit: 'LR7-context-budget',
  retry: 'LR7-retry',
  type: 'CL-TYPE',
  tools: 'LR7-schema-tools',
} as const;

export interface Sample {
  file: string;
  text: string;
  /** `limit=absent type=present`; `none`: nothing is said about the call. */
  want: string;
  /** Line and name of the call, when it is not the first that is detected. */
  call?: string;
}

/** The checks around the first model call of a file, or around `call`. */
export function flow(
  { file, text, call }: Omit<Sample, 'want'>,
  {
    callers = [],
    ...others
  }: Pick<FlowQuery, 'callersOf' | 'uses'> & {
    /** Its callers, whatever the name of the function is. */
    callers?: readonly SourceFile[];
  } = {}
) {
  const [first] = detectUnparsed({ file, text }).touchpoints;
  const [line, callee] = call?.split(' ') ?? [`${first.line}`, first.callee];
  const source = { file, text };
  const callersOf = () => ({ files: callers });
  return flowOf({ source, line: Number(line), callee, callersOf, ...others });
}

/** What the code says to the checks in `want`, in the same words. */
export function said({ want, ...sample }: Sample): string {
  const found = flow(sample);
  return want
    .split(' ')
    .map((part) => {
      const [name] = part.split('=') as [keyof typeof CHECKS];
      return `${name}=${found[CHECKS[name]]?.state ?? 'none'}`;
    })
    .join(' ');
}

const parts = (name: string, sign: RegExp) =>
  readFileSync(path.join(__dirname, name), 'utf8')
    .split(sign)
    .filter((part) => part !== '')
    .map((part) => {
      const [head, ...lines] = part.trimEnd().split('\n');
      return { head, lines };
    });

/** `### file | limit=absent … | title`, then the code of the sample. */
export const samples = (name: string) =>
  parts(name, /^### /m).map(({ head, lines }) => {
    const [file, want, title, call] = head.split(' | ');
    return { file, want, title, call, text: `${lines.join('\n')}\n` };
  });

/** `=== FRAME file`, then the code around a form, which stands at `CHECK`.
 * `## FRAME limit=absent`, then a form in each line, by the extension of its
 * frame: `py: code`, with `WORD` for each of the words that may stand behind
 * it: `py: code   << one | two`. */
export function forms(name: string) {
  const frames = new Map<string, { file: string; code: string }>();
  return parts(name, /^(?====|## )/m).flatMap(({ head, lines }) => {
    const [sign, frame, last] = head.split(' ');
    if (sign === '===') {
      const code = `${lines.join('\n')}\n`;
      frames.set(frame + path.extname(last), { file: last, code });
      return [];
    }
    return lines.flatMap((line) => {
      const [, kind, form, words = 'WORD'] =
        /^(\w+): (.*?)(?: {3}<< (.*))?$/.exec(line)!;
      const { file, code } = frames.get(`${frame}.${kind}`)!;
      return words.split(' | ').map((word) => {
        const title = form
          .replaceAll('WORD', () => word)
          .replaceAll('\\n', '\n')
          .replaceAll('\\t', '\t');
        const text = code.replaceAll('CHECK', () => title);
        return { file, title, text, want: last };
      });
    });
  });
}
