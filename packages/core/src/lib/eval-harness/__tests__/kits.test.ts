import { lex } from '../lex';
import { solutionFor } from '../solutions';

const CHECKS = [
  'CL-TYPE',
  'CL-GATE',
  'CL-EVAL',
  'LR7-context-budget',
  'LR7-retry',
  'LR7-schema-tools',
];
const filesFor = ({
  file,
  requirement,
  cls = 'text-generation',
}: {
  file: string;
  requirement: string;
  cls?: 'text-generation' | 'embedding' | 'agent-cli';
}) => solutionFor({ place: { class: cls, file, line: 3 }, requirement }).files;

/** What is left of a text when its comments are gone. */
const codeIn = (file: string, text: string) =>
  lex({ file, text }).uncommented.trim();

describe.each(['app/ask.swift', 'lib/ask.dart', 'lib/ask.ex', 'src/ask.lua'])(
  '%s, a language with no code of its own',
  (file) => {
    it.each(CHECKS)('gets the steps for %s as a comment', (requirement) => {
      const files = filesFor({ file, requirement });
      expect(JSON.stringify(files)).not.toMatch(/npm|tsx|zod|no code/);
      const step = files.at(-1)!;
      expect(step.path).toBe(`${file}:3`);
      expect(step.code).toMatch(/\w{3}/);
      expect(codeIn(file, step.code)).toBe('');
    });

    it('gets the cases for its eval, which name the file they are in', () => {
      const [cases, step] = filesFor({ file, requirement: 'CL-EVAL' });
      expect(cases.path).toBe('evals/ask.json');
      expect(step.code).toContain('evals/ask.json');
      expect(JSON.parse(cases.code)).toHaveLength(3);
      for (const c of JSON.parse(cases.code)) expect(c.must).toHaveLength(1);
    });
  }
);

it.each([
  ['text-generation', 'every field'],
  ['embedding', 'size'],
  ['agent-cli', 'exit code'],
] as const)('says what to check after a call of the kind %s', (cls, words) => {
  const [step] = filesFor({ file: 'a.swift', requirement: 'CL-TYPE', cls });
  expect(step.code).toContain(words);
});
