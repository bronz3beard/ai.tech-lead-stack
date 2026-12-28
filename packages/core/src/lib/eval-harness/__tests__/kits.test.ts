import { kitPlace } from '../kits/kit';
import { lex } from '../lex';
import { solutionFor } from '../solutions';
import { type Files, graphOf } from './fixtures/graph-of';
import { python } from './fixtures/kits/python';
import type { Edit } from './fixtures/kits/rows';

/** One line per language that has its own code. */
const LANGUAGES = [python];

/** The languages in which the scan follows a check to its proof. There the test
 * asks for all three states: a gap, still a gap after the paste alone, and
 * closed by the developer's part. Elsewhere the scan says "could not tell", so
 * the test asks only that the paste alone is no tick. */
const FOLLOWED: Readonly<Record<string, readonly string[]>> = {
  'CL-GATE': ['python'],
  'CL-EVAL': [],
};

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

/** What the scan says about one check of the call in `file`. */
async function stateOf({
  repo,
  file,
  requirement,
}: {
  repo: Files;
  file: string;
  requirement: string;
}) {
  const { touchpoints, gaps } = await graphOf(repo);
  const t = touchpoints.find((x) => x.file === file)!;
  if (
    gaps.some((g) => g.touchpointId === t.id && g.requirement === requirement)
  )
    return 'gap';
  return t.present.includes(requirement) ? 'present' : 'could not tell';
}

const sourcesIn = (repo: Files) =>
  Object.entries(repo).map(([file, text]) => ({ file, text }));

/** The repository after the developer has changed what was pasted. */
const edited = (repo: Files, edits: readonly Edit[]) =>
  edits.reduce((files, [file, from, to]) => {
    expect(files[file]).toContain(from);
    return { ...files, [file]: files[file].replace(from, to) };
  }, repo);

describe.each(LANGUAGES)('$language', ({ language, file, code, ...rows }) => {
  it.each(Object.entries(rows.written))(
    'has code for %s that counts once the developer has written their part',
    async (requirement, edits) => {
      const repo: Files = { [file]: code };
      const { files } = solutionFor({
        place: { class: 'text-generation', file, line: 1 },
        requirement,
        sources: sourcesIn(repo),
      });
      const pasted = { ...repo };
      for (const f of files) pasted[f.path] = f.code;
      const built = edited(pasted, edits);
      const states = [];
      for (const step of [repo, pasted, built])
        states.push(await stateOf({ repo: step, file, requirement }));
      if (FOLLOWED[requirement].includes(language))
        expect(states).toEqual(['gap', 'gap', 'present']);
      else {
        expect(states.slice(0, 2)).not.toContain('present');
        expect(states[2]).not.toBe('gap');
      }
    }
  );

  it.each(rows.names)(
    'names what is in $file as the language does',
    ({ file, project = {}, holds, ...paths }) => {
      const place = { class: 'text-generation', file, line: 1 } as const;
      const sources = sourcesIn({ ...project, [file]: '' });
      const [test, ...checks] = solutionFor({
        place,
        requirement: 'CL-GATE',
        sources,
      }).files;
      const [cases, program, ...more] = solutionFor({
        place,
        requirement: 'CL-EVAL',
        sources,
      }).files;
      expect(test.path).toBe(paths.test);
      expect(program.path).toBe(paths.eval);
      expect(test.code).toContain('Not written yet');
      expect(program.code).toContain('Not written yet');
      expect(program.code).toContain('at least 3 cases');
      expect(JSON.parse(cases.code)).toHaveLength(3);
      const all = [test, ...checks, cases, program, ...more];
      const text = all.map((f) => f.code).join('\n');
      for (const part of holds) expect(text).toContain(part);
      expect(JSON.stringify(all)).not.toMatch(/npm|tsx|zod/);
    }
  );
});

it('tells the code of a language the package of the file', () => {
  const sources = [
    { file: 'svc/go.mod', text: 'module example.com/shop\n' },
    { file: 'svc/my-ask/ask.go', text: 'package ask\n\nfunc Ask() {}\n' },
  ];
  const place = kitPlace({ file: 'svc/my-ask/ask.go', folder: 'svc', sources });
  expect(place.file).toBe('my-ask/ask.go');
  expect(place.unit?.home).toBe('example.com/shop/my-ask');
  expect(place.unit?.names).toEqual(['Ask']);
});
