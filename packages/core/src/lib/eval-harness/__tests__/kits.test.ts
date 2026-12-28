import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { parse as parseYaml } from 'yaml';

import { go as goKit } from '../kits/go';
import {
  evalName,
  kitPlace,
  ownerOf,
  packageOf,
  pascal,
  snake,
} from '../kits/kit';
import { commentMark, lex } from '../lex';
import { solutionFor } from '../solutions';
import { type Files, graphOf } from './fixtures/graph-of';
import { isStop } from './fixtures/open-line';
import { csharp } from './fixtures/kits/csharp';
import { go } from './fixtures/kits/go';
import { java } from './fixtures/kits/java';
import { kotlin } from './fixtures/kits/kotlin';
import { php } from './fixtures/kits/php';
import { python } from './fixtures/kits/python';
import type { Edit } from './fixtures/kits/rows';
import { ruby } from './fixtures/kits/ruby';
import { rust } from './fixtures/kits/rust';

/** One line per language that has its own code. */
const LANGUAGES = [python, go, java, kotlin, csharp, ruby, php, rust];

type State = 'gap' | 'could not tell' | 'present';
/** What the scan says about a check before the paste, after the paste alone, and
 * once the developer has written their part: the same in every language. It does
 * not follow an answer or an input in these languages, so it cannot tell there. */
const STATES: Readonly<
  Record<string, readonly [before: State, alone: State, written: State]>
> = {
  'CL-GATE': ['gap', 'gap', 'present'],
  'CL-EVAL': ['gap', 'could not tell', 'present'],
  'CL-TYPE': ['could not tell', 'could not tell', 'could not tell'],
  'LR7-context-budget': ['could not tell', 'could not tell', 'could not tell'],
  'LR7-retry': ['could not tell', 'could not tell', 'could not tell'],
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

/** The first line of a file to add. PHP prints all that is before its tag. */
const firstLine = (code: string) =>
  code.replace(/^<\?php\n\n/, '').split('\n')[0];

/** The list in a file of cases, once its first line is taken out as it says. */
function casesIn(code: string) {
  expect(firstLine(code)).toMatch(
    /^\/\/ If this file exists, .* Take this line out/
  );
  return JSON.parse(code.slice(code.indexOf('\n')));
}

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
      expect(cases.path).toBe(`evals/${evalName(file)}.json`);
      expect(step.code).toContain(cases.path);
      expect(casesIn(cases.code)).toHaveLength(3);
      for (const c of casesIn(cases.code)) expect(c.must).toHaveLength(1);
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
}): Promise<State> {
  const { touchpoints, gaps } = await graphOf(repo);
  const t = touchpoints.find((x) => x.file === file)!;
  if (
    gaps.some((g) => g.touchpointId === t.id && g.requirement === requirement)
  )
    return 'gap';
  const isMet = t.requirements.lr7.some((c) => c.id === requirement && c.met);
  return isMet || t.present.includes(requirement)
    ? 'present'
    : 'could not tell';
}

const sourcesIn = (repo: Files) =>
  Object.entries(repo).map(([file, text]) => ({ file, text }));

/** The code of a limit: the function that goes beside the one that makes the
 * call, and what it says about the call. */
const limitIn = (code: string) =>
  code.split(/^(?=\S+ Keep your call as it is\.)/m);

/** The repository after a paste. Code for the call itself goes in at a mark. */
function paste({
  repo,
  file,
  requirement,
}: {
  repo: Files;
  file: string;
  requirement: string;
}) {
  const built = { ...repo };
  const { files } = solutionFor({
    place: { class: 'text-generation', file, line: 1 },
    requirement,
    sources: sourcesIn(repo),
  });
  const putAt = (mark: string, code: string) => {
    built[file] = built[file].replace(
      new RegExp(`^([ \\t]*)\\S+ ${mark}$`, 'm'),
      (line, indent: string) =>
        `${code.replace(/^(?=.)/gm, indent)}${mark === 'BESIDE' ? `\n${line}` : ''}`
    );
  };
  for (const { path, code } of files)
    if (path !== `${file}:1`) built[path] = code;
    else if (requirement === 'LR7-context-budget') {
      const [beside, inside = ''] = limitIn(code);
      putAt('BESIDE', beside);
      putAt('BEFORE', inside);
    } else putAt(requirement === 'CL-TYPE' ? 'AFTER' : 'BEFORE', code);
  return built;
}

/** The repository after the developer has changed what was pasted. */
const edited = (repo: Files, edits: readonly Edit[]) =>
  edits.reduce((files, [file, from, to]) => {
    expect(files[file]).toContain(from);
    return { ...files, [file]: files[file].replace(from, () => to) };
  }, repo);

describe.each(LANGUAGES)('$language: $file', ({ file, code, ...rows }) => {
  it.each(Object.entries(rows.written))(
    'has code for %s that counts once the developer has written their part',
    async (requirement, edits) => {
      const start: Files = { ...rows.project, [file]: code };
      const repo =
        requirement === 'LR7-retry'
          ? edited(
              paste({ repo: start, file, requirement: 'CL-TYPE' }),
              rows.written['CL-TYPE']
            )
          : start;
      const pasted = paste({ repo, file, requirement });
      // Steps in a comment are no code.
      const codeOf = (files: Files) =>
        Object.entries(files).map(([name, text]) =>
          codeIn(name, text).replace(/\s+/g, ' ')
        );
      expect(codeOf(pasted)).not.toEqual(codeOf(repo));
      const built = edited(pasted, edits);
      const states = [];
      for (const step of [repo, pasted, built])
        states.push(await stateOf({ repo: step, file, requirement }));
      expect(states).toEqual(STATES[requirement]);
    }
  );

  it.each(Object.entries(rows.written))(
    'is tried for %s as its comments say: only their marks come off',
    (_, edits) => {
      const mark = `${commentMark(file)} `;
      for (const [, from, to] of edits)
        // Some lines say in words what goes there.
        if (from.startsWith(mark) && !/your own call|the check of/.test(from))
          expect(to).toBe(from.slice(mark.length));
      const named = (texts: string[]) =>
        texts.join('\n').match(/your_?fields/gi)?.length ?? 0;
      expect(named(edits.map(([, , to]) => to))).toBeGreaterThanOrEqual(
        named(edits.map(([, from]) => from))
      );
    }
  );

  /** The repository with only this check pasted, and with it written. */
  const checkedBy = (requirement: string) => {
    const start: Files = { ...rows.project, [file]: code };
    const pasted = paste({ repo: start, file, requirement });
    return { pasted, built: edited(pasted, rows.written[requirement]) };
  };
  const STOPS = 'Not written yet';

  it.each(['CL-GATE', 'CL-EVAL'])(
    'proves nothing for %s until all of it is written',
    async (requirement) => {
      const { pasted, built } = checkedBy(requirement);
      const edits = rows.written[requirement];
      // The call takes the place of the line that stops the program.
      const only = (isCall: boolean) =>
        edited(
          pasted,
          edits.filter(([, from]) => from.includes(STOPS) === isCall)
        );
      const ask = (repo: Files) => stateOf({ repo, file, requirement });
      const given = await ask(pasted);
      expect(given).not.toBe('present');
      expect(await ask(only(false))).toBe(given);
      expect(await ask(only(true))).not.toBe('present');
      expect(await ask(built)).toBe('present');
      // Also in a comment these words would take the tick away.
      expect(JSON.stringify(built)).not.toContain(STOPS);
    }
  );

  it('keeps its test while the call has a part that is not written', async () => {
    const { built } = checkedBy('CL-GATE');
    const repo = paste({ repo: built, file, requirement: 'LR7-retry' });
    expect(repo[file]).toContain(STOPS);
    const requirement = 'CL-GATE';
    expect(await stateOf({ repo, file, requirement })).toBe('present');
  });

  it('gives a limit that knows nothing of the call but its text', () => {
    const [{ code: text }] = filesFor({
      file,
      requirement: 'LR7-context-budget',
    });
    const [beside, inside] = limitIn(text);
    expect(codeIn(file, beside)).toMatch(/fit_?to_?context/i);
    expect(codeIn(file, beside)).not.toContain('prompt');
    expect(inside).toMatch(/fit_?to_?context\(\$?prompt, 3000\)/i);
    expect(codeIn(file, inside)).toBe('');
  });

  it.each(['LR7-context-budget', 'LR7-retry'])(
    'leaves the call of the developer as it is for %s',
    (requirement) => {
      const flat = (text: string) => text.replace(/\s+/g, ' ');
      const [, call] = /BEFORE\n([^]*?)\n.*AFTER/.exec(code)!;
      const start = { ...rows.project, [file]: code };
      const repo =
        requirement === 'LR7-retry'
          ? edited(
              paste({ repo: start, file, requirement: 'CL-TYPE' }),
              rows.written['CL-TYPE']
            )
          : start;
      const built = edited(
        paste({ repo, file, requirement }),
        rows.written[requirement]
      );
      expect(built[file]).not.toContain('Not written yet');
      const text = built[file].replace(
        /fit_?to_?context\((\$?prompt), 3000\)\??/gi,
        '$1'
      );
      expect(flat(text)).toContain(flat(call));
      const [{ code: says }] = filesFor({ file, requirement });
      expect(says).toMatch(/your (?:own )?call (?:in here )?as it is/);
    }
  );

  it('reads in the second try only fields that its answer has', () => {
    const [shape, retry] = ['CL-TYPE', 'LR7-retry'].map(
      (requirement) => filesFor({ file, requirement })[0].code
    );
    for (const [, name] of retry.matchAll(/\banswer\.(\w+)/gi))
      expect(shape).toContain(name);
  });

  it('has code for every check that needs some', () => {
    expect(Object.keys(rows.written).sort()).toEqual(
      Object.keys(STATES).sort()
    );
  });

  it('leaves the check of the answer to the developer', () => {
    const [{ code: text }] = filesFor({ file, requirement: 'CL-TYPE' });
    expect(codeIn(file, text)).toMatch(/replace_?with_?your_?fields/i);
    const [, check] = text.split('use only "answer" from here on:');
    expect(check).toMatch(/answer/i);
    expect(codeIn(file, check)).toBe('');
  });

  it.each(['CL-GATE', 'CL-EVAL'])(
    'says for %s what a person has to know who never did this',
    (requirement) => {
      const { files } = solutionFor({
        place: { class: 'text-generation', file, line: 1 },
        requirement,
        sources: sourcesIn({ ...rows.project, [file]: code }),
      });
      const isEval = requirement === 'CL-EVAL';
      const { code: program } = files[isEval ? 1 : 0];
      expect(program).toContain('Not written yet');
      // Without the marks, as one line.
      const says = program.replace(/\s*\n(?:\/\/|#) /g, ' ');
      expect(says).toContain(
        'Is the call in main, outside of any function, or in a function that gives nothing back? Then first move it'
      );
      expect(says.includes('A test asks no real model')).toBe(!isEval);
      expect(says).toMatch(/Where it says "ask", put the name of your own/);
    }
  );

  it.each(['CL-GATE', 'CL-EVAL'])(
    'says for %s whether the code does its work for real',
    (requirement) => {
      const { files } = solutionFor({
        place: { class: 'text-generation', file, line: 1 },
        requirement,
        sources: sourcesIn({ ...rows.project, [file]: code }),
      });
      const isEval = requirement === 'CL-EVAL';
      const says = files[isEval ? 1 : 0].code.replace(/\s*\n(?:\/\/|#) /g, ' ');
      expect(
        says.includes(
          'An eval asks the real model through your own function. Does that function also save or send something? Then the eval does it too: call only the part that asks the model.'
        )
      ).toBe(isEval);
    }
  );

  it('has the tick for a judge once it has run', async () => {
    const requirement = 'CL-JUDGE';
    const repo: Files = { ...rows.project, [file]: code };
    const [judge, , record, script] = solutionFor({
      place: { class: 'text-generation', file, line: 1 },
      requirement,
      sources: sourcesIn(repo),
    }).files;
    const plain = (text: string) => text.replace(/^\/\/ .*\n/gm, '');
    const built = {
      ...repo,
      [judge.path]: judge.code,
      [record.path]: plain(record.code).replace('<YYYY-MM-DD>', '2026-12-24'),
      [script.path]: `{"scripts": {${plain(script.code)}}}`,
    };
    const done = {
      ...built,
      [judge.path.replace('.mts', '-labels.jsonl')]:
        '{"id":"1","human":true,"judge":true}\n{"id":"2","human":false,"judge":false}\n',
    };
    const states = [];
    for (const step of [repo, built, done])
      states.push(await stateOf({ repo: step, file, requirement }));
    expect(states).toEqual(['gap', 'could not tell', 'present']);
  });

  it('stops at each open line with a word that ends a program', () => {
    const repo: Files = { ...rows.project, [file]: code };
    const open = ['CL-GATE', 'CL-EVAL', 'LR7-retry'].map((requirement) =>
      Object.values(paste({ repo, file, requirement }))
        .flatMap((text) => text.split('\n'))
        .filter((line) => line.includes(STOPS))
    );
    expect(open.map((lines) => lines.length)).toEqual([1, 1, 1]);
    for (const [line] of open) expect(isStop(line)).toBe(true);
  });

  it('names the packages it needs and the versions they were tried with', () => {
    const sources = sourcesIn({ ...rows.project, [file]: code });
    const text = CHECKS.flatMap(
      (requirement) =>
        solutionFor({
          place: { class: 'text-generation', file, line: 1 },
          requirement,
          sources,
        }).files
    )
      .map((f) => f.code)
      .join('\n');
    for (const name of rows.packages)
      expect(text).toMatch(new RegExp(`${name} \\(tried with \\d`));
  });

  it('says what the text is when it is no answer to read as JSON', () => {
    const codeFor = (cls: 'embedding' | 'agent-cli') =>
      filesFor({ file, requirement: 'CL-TYPE', cls })[0].code;
    expect(codeFor('agent-cli')).toMatch(/exit code/);
    expect(codeFor('agent-cli')).toMatch(/replace_?with_?your_?fields/i);
    expect(codeFor('embedding')).toMatch(/size/);
    expect(codeIn(file, codeFor('embedding'))).toBe('');
  });

  it.each(rows.names)(
    'names what is in $file as the language does',
    ({ file, code: own, line = 1, project = {}, holds, ...paths }) => {
      const place = { class: 'text-generation', file, line } as const;
      const sources = sourcesIn(
        own === undefined ? project : { ...project, [file]: own }
      );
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
      // A language can say it in words where there can be no code.
      for (const { path, code } of [test, program])
        if (path === `${file}:1`) expect(codeIn(file, code)).toBe('');
        else expect(code).toContain('Not written yet');
      if (program.path !== `${file}:1`)
        expect(program.code).toContain('at least 3 cases');
      expect(casesIn(cases.code)).toHaveLength(3);
      for (const { path, code } of [test, program])
        if (path !== `${file}:1`)
          expect(firstLine(code)).toBe(
            `${commentMark(file)} If this file exists, keep it and add only what is missing.`
          );
      const all = [test, ...checks, cases, program, ...more];
      const text = all.map((f) => f.code).join('\n');
      for (const part of holds) expect(text).toContain(part);
      expect(JSON.stringify(all)).not.toMatch(/npm|tsx|zod/);
    }
  );
});

it('gives a Go program its test when the call has left main, as the recipe says', async () => {
  const file = 'main.go';
  const asks = `r, err := openai.NewClient().Responses.New(ctx, params(q))`;
  const writes = 'os.WriteFile("a.txt", []byte(text), 0o600)';
  const start = 'package main\n\nimport "github.com/openai/openai-go/v3"\n\n';
  const before = {
    'go.mod': 'module example.com/shop\n',
    [file]: `${start}func main() {\n\tq := os.Args[1]\n\t${asks}\n\ttext := r.OutputText()\n\t${writes}\n}\n`,
  };
  const requirement = 'CL-GATE';
  expect(await stateOf({ repo: before, file, requirement })).toBe('gap');
  const pasted = paste({ repo: before, file, requirement });
  const after = edited(
    {
      ...pasted,
      [file]: `${start}func Digest(q string) (string, error) {\n\t${asks}\n\treturn r.OutputText(), err\n}\n\nfunc main() {\n\ttext, _ := Digest(os.Args[1])\n\t${writes}\n}\n`,
    },
    [
      ['main_test.go', '// text, err := Ask(', 'text, err := Digest('],
      [
        'main_test.go',
        't.Fatal("Not written yet")',
        'if text != "A digest." {\n\t\tt.Fatal(text, err)\n\t}',
      ],
    ]
  );
  expect(await stateOf({ repo: after, file, requirement })).toBe('present');
});

it.each([
  ['go', 'main.go', 'digest/digest.go', 'package main\n', 'package digest\n'],
  ['rust', 'src/main.rs', 'src/ask.rs', '\n', 'pub fn ask() {}\n'],
])(
  'says for a %s program that a scan after the move gives the code of its eval',
  (_, program, moved, before, after) => {
    const evalOf = (file: string, text: string) => {
      const { files } = solutionFor({
        place: { class: 'text-generation', file, line: 1 },
        requirement: 'CL-EVAL',
        sources: sourcesIn({
          'go.mod': 'module example.com/shop\n',
          'Cargo.toml': '[package]\nname = "shop"\n',
          'src/lib.rs': 'pub mod ask;\n',
          [file]: text,
        }),
      });
      return files[1].code.replace(/\n\/\/ /g, ' ');
    };
    const says = evalOf(program, before);
    expect(says).toMatch(/First move the function .* and scan again/);
    expect(says).not.toContain('Not written yet');
    expect(evalOf(moved, after)).toContain('Not written yet');
  }
);

describe('the names a language can use', () => {
  const GO = 'package ask\n\nfunc Ask() {}\n';
  const RUST = 'pub fn ask() {}\n';
  // file, its text, the project files above it, its package, what it declares.
  // For Java, a Kotlin function in no class is in the class of its file.
  it.each<[string, string, Files, string, string]>([
    [
      'svc/my-ask/ask.go',
      GO,
      { 'svc/go.mod': 'module example.com/shop\n' },
      'example.com/shop/my-ask',
      'Ask',
    ],
    ['svc/my-ask/ask.go', GO, {}, '', 'Ask'],
    [
      'core/src/main/java/shop/Ask.java',
      'package shop;\npublic class Ask {}\n',
      {},
      'shop',
      'Ask',
    ],
    ['src/main/kotlin/Ask.kt', 'fun ask() = 1\n', {}, '', 'ask AskKt'],
    [
      'src/Shop/Ask.cs',
      'namespace Shop.Ai;\nclass Ask {}\n',
      {},
      'Shop.Ai',
      'Ask',
    ],
    [
      'src/Ask.php',
      '<?php\nnamespace App\\Ai;\nfunction ask() {}\n',
      {},
      'App.Ai',
      'ask',
    ],
    [
      'src/ai/ask.rs',
      RUST,
      { 'Cargo.toml': '[package]\nname = "my-crate"\n' },
      'my_crate.ai.ask',
      'ask',
    ],
    ['src/ai/ask.rs', RUST, {}, '', 'ask'],
  ])('%s', (file, text, project, home, declared) => {
    const sources = sourcesIn({ ...project, [file]: text });
    const place = kitPlace({ file, folder: '', sources });
    expect(packageOf(place)).toBe(home);
    expect(place.unit?.names).toEqual(declared.split(' '));
  });

  it('has none when the text of the file is not at hand', () => {
    const place = kitPlace({
      file: 'svc/a/ask.go',
      folder: 'svc',
      sources: [],
    });
    expect(place).toMatchObject({ file: 'a/ask.go', name: 'ask', unit: null });
    expect(packageOf(place)).toBe('');
  });

  // pytest, PHPUnit, the compilers of Go, Kotlin and C#, and cargo stop at two
  // tests of one name; with RSpec the second would go into the file of the first.
  it.each<[string, string, Files]>([
    ['app/a/ask.py', 'app/b/ask.py', {}],
    ['lib/a/ask.rb', 'lib/b/ask.rb', {}],
    ['src/a/ask.php', 'src/b/ask.php', {}],
    [
      'src/a/ask.rs',
      'src/b/ask.rs',
      { 'Cargo.toml': '[package]\nname = "x"\n', 'src/lib.rs': '' },
    ],
    ['Shop/A/Ask.cs', 'Shop/B/Ask.cs', { 'Shop/Shop.csproj': '' }],
    ['src/main/java/Ask.java', 'src/main/java/Ask.kt', {}],
    // One package can have files in two folders, and two modules one package.
    ['src/main/kotlin/a/ask.kt', 'src/main/kotlin/b/ask.kt', {}],
    [
      'core/src/main/java/shop/Ask.java',
      'app/src/main/java/shop/Ask.java',
      { 'settings.gradle': '' },
    ],
    // Two projects with the same folders.
    [
      'services/a/app/ask.py',
      'services/b/app/ask.py',
      { 'services/a/pyproject.toml': '', 'services/b/pyproject.toml': '' },
    ],
    ['ask/my-ask.go', 'ask/my_ask.go', { 'go.mod': 'module x\n' }],
  ])(
    'gives %s and %s tests that can stand side by side',
    (one, two, project) => {
      const TEXTS: Files = {
        cs: 'class Ask {}\n',
        go: 'package ask\n',
        java: 'class Ask {}\n',
        kt: 'fun ask() = 1\n',
        php: '<?php\nfunction ask() {}\n',
        py: '',
        rb: '',
        rs: 'pub fn ask() {}\n',
      };
      for (const requirement of ['CL-GATE', 'CL-EVAL']) {
        const names = [one, two].map((file) => {
          const text = TEXTS[file.split('.')[1]];
          const { files } = solutionFor({
            place: { class: 'text-generation', file, line: 1 },
            requirement,
            sources: sourcesIn({ ...project, [file]: text }),
          });
          const { path, code } = files.find((f) =>
            /\.(?!json|yml)\w+$/.test(f.path)
          )!;
          // Not only the folder has to differ, and in Go the function does too.
          const own = path.replace(/^.*\/(?!main\.go)/, '');
          return [path, /func (Test\w+)/.exec(code)?.[1] ?? own];
        });
        expect(names[0][0]).not.toBe(names[1][0]);
        expect(names[0][1]).not.toBe(names[1][1]);
      }
    }
  );

  it.each([
    ['app/report.v2.py', 'module.ask'],
    ['lambda/ask.py', 'ask'],
  ])('loads %s in Python with the lines it prints', (file, ask) => {
    const [{ code }] = filesFor({ file, requirement: 'CL-GATE' });
    const lines = code
      .split('\n')
      .filter((l) => /^# (?:import |ask = |spec|module = )/.test(l))
      .map((l) => l.slice(2));
    const cwd = mkdtempSync(path.join(os.tmpdir(), 'eh-python-'));
    try {
      mkdirSync(path.dirname(path.join(cwd, file)));
      writeFileSync(
        path.join(cwd, file),
        'def ask(q):\n    return "ok " + q\n'
      );
      const program = [...lines, `print(${ask}("a"))`].join('\n');
      const run = spawnSync('python3', ['-c', program], {
        cwd,
        encoding: 'utf8',
      });
      expect(run.error).toBeUndefined();
      expect(run.stderr).toBe('');
      expect(run.stdout).toBe('ok a\n');
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it('gives a Go eval a folder that an import path can name', () => {
    const file = 'ask/señal.go';
    const sources = sourcesIn({
      'go.mod': 'module example.com/shop\n',
      [file]: 'package ask\n',
    });
    const place = kitPlace({ file, folder: '', marker: 'go.mod', sources });
    const text = JSON.stringify(goKit.eval(place));
    expect(text).toContain('"path":"evals/ask--seal-f8a6453a/main.go"');
    expect(text).toContain('go run ./evals/ask--seal-f8a6453a\\n');
    // Any file can have those letters.
    expect(text).toContain('evals/ask--señal-f8a6453a.json');
  });

  it.each([
    // Go takes a folder with a dash in front for an option.
    ['ñ.go', '13357519'],
    // `./...` leaves out a folder with a dot in front.
    ['ñ.v2.go', 'v2-7906d33d'],
  ])(
    'starts the folder of the Go eval of %s with a letter or a number',
    (file, folder) => {
      const sources = sourcesIn({
        'go.mod': 'module example.com/shop\n',
        [file]: 'package shop\n',
      });
      const place = kitPlace({ file, folder: '', marker: 'go.mod', sources });
      const text = JSON.stringify(goKit.eval(place));
      expect(text).toContain(`"path":"evals/${folder}/main.go"`);
    }
  );

  describe('a Go package with a name that the eval has too', () => {
    const evalFor = (name: string) => {
      const file = `${name}/ask.go`;
      const { files } = solutionFor({
        place: { class: 'text-generation', file, line: 1 },
        requirement: 'CL-EVAL',
        sources: sourcesIn({
          'go.mod': 'module example.com/shop\n',
          [file]: `package ${name}\n`,
        }),
      });
      return files[1].code;
    };
    const plain = evalFor('shop');
    const code = lex({ file: 'main.go', text: plain }).code;
    // A keyword is no name, and no program can import `main`.
    const NAMES = [...new Set(code.match(/\b[a-z]\w*/g))].filter(
      (name) =>
        !/^(?:main|package|import|func|return|var|struct|if|for|range|else)$/.test(
          name
        )
    );

    it('has some to test with', () => {
      expect(NAMES).toEqual(
        expect.arrayContaining([
          'answer',
          'json',
          'fmt',
          'os',
          'strings',
          'text',
        ])
      );
      expect(NAMES).not.toContain('shop');
    });

    it.each(NAMES)('gets another name in it: %s', (name) => {
      const own = evalFor(name);
      expect(own).toContain(`\t// ${name}pkg "example.com/shop/${name}"\n`);
      expect(own).toContain(`\t// return ${name}pkg.Ask(question)\n`);
    });

    it.each(['shop', 'here', 'real', 'mustnot'])(
      'keeps the name %s',
      (name) => {
        const own = evalFor(name);
        expect(own).toContain(`\t// "example.com/shop/${name}"\n`);
        expect(own).toContain(`\t// return ${name}.Ask(question)\n`);
      }
    );
  });

  it('gives each file an eval of its own, also as a word with no signs', () => {
    expect(evalName('app/client.ts')).toBe('app--client');
    expect(evalName('app/client.py')).toBe('app--client-fad8b102');
    const files = [
      ...['app/client.ts', 'app/client.py', 'app/client.go', 'app/client.md'],
      ...['app--client.py', 'app_client.py', 'app/client/__init__.py'],
      ...['a/ask.py', 'b/ask.py', 'a-b/ask.py', 'a_b/ask.py', 'a/b_ask.py'],
    ];
    const names = files.map((file) => evalName(file));
    expect(new Set(names.map(snake)).size).toBe(files.length);
  });

  it.each([
    ['ask', 'Ask'],
    ['my-ask', 'MyAsk'],
    ['my_ask', 'MyAsk'],
    ['order.service', 'OrderService'],
    ['OrderAsk', 'OrderAsk'],
    ['order--service', 'OrderService'],
    ['ask_', 'Ask'],
    ['2fa', '_2fa'],
    // A scope of npm, or a space.
    ['@acme my+ask', 'AcmeMyAsk'],
  ])('turns %s into the class name %s', (name, expected) => {
    expect(pascal(name)).toBe(expected);
  });
});

it.each(['src/main/java/Ask.java', 'src/main/kotlin/Ask.kt'])(
  'stops in %s at the answer null, which Jackson reads without an error',
  (file) => {
    const [{ code }] = filesFor({ file, requirement: 'CL-TYPE' });
    expect(code).toMatch(/(?:if \(answer == null\)|\?:) throw .*is null/);
    // What the check throws has to be what the second try catches.
    const [{ code: retry }] = filesFor({ file, requirement: 'LR7-retry' });
    const caught = /catch \((?:e: )?(\w+)/.exec(retry)![1];
    const thrown = /throw (?:new )?(\w+)\(.*is null/.exec(code)![1];
    expect(
      {
        IllegalStateException: 'IllegalStateException',
        // Jackson makes this one a kind of the other.
        JsonMappingException: 'JsonProcessingException',
      }[thrown]
    ).toBe(caught);
    if (thrown.startsWith('Json')) expect(code).toContain(`databind.${thrown}`);
  }
);

/** By the file of a call and its text: what the recipe calls `ask` on. */
const OWNERS: [file: string, code: string, owner: string][] = [
  // A type of any kind, with another type beside it.
  [
    'Assistant.java',
    'package shop;\npublic record Assistant(String n) {\n    static String ask(String p) { return p; }\n}\nclass Helper {}\n',
    'Assistant',
  ],
  [
    'Assistant.java',
    'package shop;\npublic enum Assistant {\n    X;\n    static String ask(String p) { return p; }\n}\nclass Helper {}\n',
    'Assistant',
  ],
  [
    'Assistant.java',
    'package shop;\npublic interface Assistant {\n    static String ask(String p) { return p; }\n}\nclass Echo implements Assistant {}\n',
    'Assistant',
  ],
  [
    'Assistant.java',
    'package shop;\nrecord Answer(String a) {}\npublic record Assistant(String n) {\n    static String ask(String p) { return p; }\n}\n',
    'Assistant',
  ],
  [
    'Assistant.java',
    'package shop;\npublic interface Assistant {\n    static String ask(String p) { return p; }\n}\n',
    'Assistant',
  ],
  [
    'Assistant.java',
    'package shop;\npublic record Assistant(String n) {\n    static String ask(String p) { return p; }\n}\n',
    'Assistant',
  ],
  [
    'Chat_Client.java',
    'package shop;\nclass Helper {}\npublic class Chat_Client {\n    static String ask(String p) { return p; }\n}\n',
    'Chat_Client',
  ],
  [
    'Chat_Client.java',
    'package shop;\npublic class Chat_Client {\n    static String ask(String p) { return p; }\n}\nclass Helper {}\n',
    'Chat_Client',
  ],
  [
    'Ask.java',
    'package shop;\n/** The class Foo is not here. */\npublic class Ask {\n    static String ask(String p) { return "class Bar"; }\n}\n',
    'Ask',
  ],
  [
    'Assistant.cs',
    'namespace Shop;\npublic record Assistant(string N)\n{\n    public static Task<string> AskAsync(string p) => Task.FromResult(p);\n}\npublic class Options { }\n',
    'Assistant',
  ],
  [
    'Assistant.cs',
    'namespace Shop;\npublic struct Assistant\n{\n    public static Task<string> AskAsync(string p) => Task.FromResult(p);\n}\npublic class Options { }\n',
    'Assistant',
  ],
  [
    'Chat_Client.cs',
    'namespace Shop;\npublic class Options { }\npublic class Chat_Client\n{\n    public static Task<string> AskAsync(string p) => Task.FromResult(p);\n}\n',
    'Chat_Client',
  ],
  [
    'Chat.cs',
    'namespace Shop;\npublic class Question { public string Text { get; set; } = ""; }\npublic static class ChatService\n{\n    public static Task<string> AskAsync(string p) => Task.FromResult(p);\n}\n',
    'ChatService',
  ],
  [
    'Assistant.cs',
    'namespace Shop\n{\n    public static class Assistant\n    {\n        public static Task<string> AskAsync(string p) => Task.FromResult(p);\n    }\n}\n',
    'Assistant',
  ],
  [
    'Assistant.cs',
    'namespace Shop;\n[Obsolete] public static class Assistant { public static Task<string> AskAsync(string p) => Task.FromResult(p); }\n',
    'Assistant',
  ],
  [
    'bot.cs',
    'namespace Shop;\npublic static class Bot\n{\n    public static Task<string> AskAsync<T>(string p) where T : class, new() => Task.FromResult(p);\n}\n',
    'Bot',
  ],
  [
    'chat.kt',
    'package shop\n\ndata class Chat(val text: String)\n\nfun ask(prompt: String) = prompt\n',
    'ChatKt',
  ],
  [
    'chat.kt',
    'package shop\n\nclass Chat\n\nfun ask(prompt: String) = prompt\n',
    'ChatKt',
  ],
  [
    'bot.kt',
    'package shop\n\ndata class Assistant(val n: String = "") {\n    fun ask(prompt: String) = prompt\n}\n',
    'new Assistant()',
  ],
  [
    'bot.kt',
    'package shop\n\nobject Assistant {\n    fun ask(prompt: String) = prompt\n}\n',
    'Assistant.INSTANCE',
  ],
  [
    'bot.kt',
    'package shop\n\nclass Assistant {\n    fun ask(prompt: String) = prompt\n}\n',
    'new Assistant()',
  ],
  [
    'bot.kt',
    'package shop\n\nenum class Kind { A }\n\nobject Assistant {\n    fun ask(prompt: String) = prompt\n}\n',
    'Assistant.INSTANCE',
  ],
  [
    'ask-me.kt',
    'package shop\n\nfun ask(prompt: String) = prompt\n',
    'Ask_meKt',
  ],
  // The type that holds the call is not the one with the name of the file.
  [
    'Shop.java',
    'package shop;\npublic class Shop {\n    int total() { return 1; }\n}\nclass Client {\n    static String ask(String p) {\n        return p;\n    }\n}\n',
    'Client',
  ],
  [
    'Shop.cs',
    'namespace Shop;\npublic class Shop\n{\n    int Total() => 1;\n}\npublic class Client\n{\n    public static Task<string> AskAsync(string p)\n    {\n        return Task.FromResult(p);\n    }\n}\n',
    'Client',
  ],
  [
    'shop.kt',
    'package shop\n\nclass Shop {\n    fun total() = 1\n}\n\nclass Client(val url: String = "{") {\n    fun ask(prompt: String): String {\n        return prompt\n    }\n}\n',
    'new Client()',
  ],
  // In a type inside another one, and after one that has ended.
  [
    'Shop.java',
    'package shop;\npublic class Shop {\n    @SuppressWarnings({"a", "b"})\n    enum Kind { A { int n() { return 1; } } }\n    static class Client {\n        static String ask(String p) { return p; }\n    }\n}\n',
    'Shop.Client',
  ],
  [
    'Shop.cs',
    'namespace Shop;\npublic class Shop\n{\n    public class Options { }\n    public static object AskAsync(string p)\n    {\n        return p;\n    }\n}\n',
    'Shop',
  ],
  [
    'Shop.cs',
    'namespace Shop;\npublic class Shop\n{\n    public static T AskAsync<T, U>(string p) where T : class where U : struct\n    {\n        return Read<T, U>(p);\n    }\n}\n',
    'Shop',
  ],
  [
    'shop.kt',
    'package shop\n\nclass Shop {\n    companion object {\n        fun ask(prompt: String) = prompt\n    }\n}\n',
    'Shop.Companion',
  ],
  [
    'shop.kt',
    'package shop\n\nclass Shop {\n    companion object Tools {\n        fun ask(prompt: String) = prompt\n    }\n}\n',
    'Shop.Tools',
  ],
  [
    'shop.kt',
    'package shop\n\nclass Shop {\n    object Tools {\n        fun ask(prompt: String) = prompt\n    }\n}\n',
    'Shop.Tools.INSTANCE',
  ],
  // The brace after a class without a body belongs to what follows it.
  [
    'shop.kt',
    'package shop\n\nclass Shop private constructor(val id: Int)\n\nfun ask(prompt: String): String {\n    return prompt\n}\n',
    'ShopKt',
  ],
  [
    'shop.kt',
    'package shop\n\nclass Shop\n\nval ask = { prompt: String ->\n    prompt\n}\n',
    'ShopKt',
  ],
];
describe('the type that holds the call', () => {
  const FOLDERS: Readonly<Record<string, string>> = {
    java: 'src/main/java/shop',
    kt: 'src/main/kotlin/shop',
    cs: 'src/Shop',
  };
  const PROJECT: Files = {
    'Shop.sln': '',
    'build.gradle': '',
    'src/Shop/Shop.csproj': '',
  };

  it.each(OWNERS)('in %s with %j is %s', (name, code, owner) => {
    const file = `${FOLDERS[name.split('.')[1]]}/${name}`;
    const lines = code.split('\n');
    const start = lines.findIndex((l) => /\bask(?:Async)?\b/i.test(l));
    // The call itself is one line lower in a body with lines of its own.
    const line = start + 1 + (/^\s+return\b/.test(lines[start + 1]) ? 1 : 0);
    for (const requirement of ['CL-GATE', 'CL-EVAL']) {
      const { files } = solutionFor({
        place: { class: 'text-generation', file, line },
        requirement,
        sources: sourcesIn({ ...PROJECT, [file]: code }),
      });
      const printed = files.map((f) => f.code).join('\n');
      const call = name.endsWith('.cs') ? 'AskAsync' : 'ask';
      expect(printed).toContain(` ${owner}.${call}(`);
    }
  });

  it.each([
    [
      'Chat_Client.java',
      'class Helper {}\nclass Chat_Client {}\n',
      'Chat_Client',
    ],
    ['order-ask.java', 'class Helper {}\nclass OrderAsk {}\n', 'OrderAsk'],
    ['order-ask.java', 'class Helper {}\nclass Orderask {}\n', 'Orderask'],
    ['order-ask.java', 'class Helper {}\n', 'OrderAsk'],
  ])(
    'is the one with the name of %s when no type holds the line',
    (name, code, owner) => {
      const file = `src/main/java/${name}`;
      const { files } = solutionFor({
        place: { class: 'text-generation', file, line: 99 },
        requirement: 'CL-GATE',
        sources: sourcesIn({ [file]: `\n${code}` }),
      });
      expect(files[0].code).toContain(` ${owner}.ask(`);
    }
  );

  it.each(['class A {', '{', '(', 'class A ', '}'])(
    'is found within 2 seconds in a file of 1 MB full of %j',
    (part) => {
      const file = 'src/main/java/shop/Ask.java';
      const text = part.repeat(1_000_000 / part.length);
      const started = process.cpuUsage();
      const sources = [{ file, text }];
      ownerOf(kitPlace({ file, folder: '', line: 2, sources }));
      const { user, system } = process.cpuUsage(started);
      expect((user + system) / 1000).toBeLessThan(2_000);
    }
  );
});

describe('the JUnit 4 tests that a Java project has already', () => {
  const FILE = 'core/src/main/java/shop/Ask.java';
  const JUPITER =
    "testImplementation 'org.junit.jupiter:junit-jupiter:5.14.0'\n";
  const pasted = (project: Files) =>
    ['CL-GATE', 'CL-EVAL'].map((requirement) => {
      const { files } = solutionFor({
        place: { class: 'text-generation', file: FILE, line: 1 },
        requirement,
        sources: sourcesIn({
          ...project,
          [FILE]: 'package shop;\nclass Ask {}\n',
        }),
      });
      return files.find((f) => f.path.endsWith('.java'))!.code;
    });
  const ENGINE =
    'org.junit.vintage:junit-vintage-engine (tried with 5.14 and 6.1';
  const inPom = (group: string, artifact: string, more = '') =>
    `<dependency>\n <groupId>${group}</groupId>\n <artifactId>${artifact}</artifactId>\n${more}</dependency>\n`;
  /** A package that leaves out one of those it brings. */
  const without = (group: string, artifact: string) =>
    inPom(
      'org.testcontainers',
      'testcontainers',
      `<exclusions>\n<exclusion>\n <groupId>${group}</groupId>\n <artifactId>${artifact}</artifactId>\n</exclusion>\n</exclusions>\n`
    );
  const JUPITER_POM = inPom('org.junit.jupiter', 'junit-jupiter');

  it.each<[string, Files]>([
    [
      'the pom above the module',
      {
        'pom.xml':
          '<dependency>\n <groupId>junit</groupId>\n <artifactId>junit</artifactId>\n</dependency>',
        'core/pom.xml': '',
      },
    ],
    [
      'the build of the module, which has JUnit 5 too',
      {
        'core/build.gradle': `testImplementation 'junit:junit:4.13.2'\n${JUPITER}`,
      },
    ],
    [
      'a version catalogue',
      {
        'core/build.gradle.kts': 'testImplementation(libs.junit)\n',
        'gradle/libs.versions.toml':
          'junit = { group = "junit", name = "junit", version = "4.13.2" }\n',
      },
    ],
    [
      'the form with three arguments',
      {
        'core/build.gradle.kts': `testImplementation("junit", "junit", "4.13.2")\n${JUPITER}`,
      },
    ],
    [
      'a pom that also leaves them out of a package',
      {
        'core/pom.xml':
          without('junit', 'junit') + JUPITER_POM + inPom('junit', 'junit'),
      },
    ],
    [
      'a pom that leaves out the engine',
      {
        'core/pom.xml':
          without('org.junit.vintage', 'junit-vintage-engine') +
          inPom('junit', 'junit'),
      },
    ],
  ])('keep running: %s names them', (_, project) => {
    for (const code of pasted(project)) {
      expect(code).toContain('// This project has JUnit 4');
      expect(code).toContain(ENGINE);
    }
  });

  it.each<[string, Files]>([
    ['no project file is at hand', {}],
    ['its build is elsewhere', { 'core/build.gradle': "id 'our-java'\n" }],
    [
      'only another module names a version',
      { 'core/build.gradle': '', 'web/build.gradle': JUPITER },
    ],
    [
      // As in the poms of Spring Boot 2.2, which brings JUnit 5 without its name.
      'its pom leaves out the engine and names no version',
      {
        'core/pom.xml': without('org.junit.vintage', 'junit-vintage-engine'),
      },
    ],
  ])('are asked for when %s', (_, project) => {
    for (const code of pasted(project)) {
      expect(code).toContain('// Does this project have tests of JUnit 4');
      expect(code).toContain(ENGINE);
    }
  });

  it.each<[string, Files]>([
    ['it has JUnit 5 only', { 'core/build.gradle': JUPITER }],
    [
      'its pom leaves JUnit 4 out of a package',
      { 'core/pom.xml': JUPITER_POM + without('junit', 'junit') },
    ],
    [
      'its build leaves JUnit 4 out',
      {
        'core/build.gradle': `${JUPITER}configurations.all { exclude group: 'junit', module: 'junit' }\n`,
      },
    ],
    [
      'its build in Kotlin leaves JUnit 4 out',
      {
        'core/build.gradle.kts': `testImplementation("org.testcontainers:testcontainers:1.21.0") {\n  exclude(group = "junit", module = "junit")\n}\n${JUPITER}`,
      },
    ],
    [
      'it has the engine for them',
      {
        'core/build.gradle': `testImplementation 'junit:junit:4.13.2'\n${JUPITER}testRuntimeOnly 'org.junit.vintage:junit-vintage-engine:5.14.0'\n`,
      },
    ],
  ])('need no word when %s', (_, project) => {
    for (const code of pasted(project))
      expect(code).not.toMatch(/JUnit 4|vintage/);
  });
});

describe('a name that a command could read as something else', () => {
  const CODE = 'namespace Shop;\nclass Ask {}\n';
  const filesOf = (requirement: string, repo: Files) => {
    const [file] = Object.keys(repo);
    const place = { class: 'text-generation', file, line: 1 } as const;
    return solutionFor({ place, requirement, sources: sourcesIn(repo) }).files;
  };

  it.each<[string, Files]>([
    ['the solution', { 'Ask.cs': CODE, 'My Shop.sln': '', 'App.csproj': '' }],
    ['the solution', { 'Ask.cs': CODE, '$(id).sln': '', 'App.csproj': '' }],
    ['the project', { 'src/A/Ask.cs': CODE, 'src/A/A $(id).csproj': '' }],
    [
      'the folder of the tests',
      { 'src/A/Ask.cs': CODE, 'src/A/A.csproj': '', 't;id/A.Tests.csproj': '' },
    ],
    [
      'the folder of the tests, as an option',
      { 'src/A/Ask.cs': CODE, 'src/A/A.csproj': '', '-t/A.Tests.csproj': '' },
    ],
    [
      'the folder of the tests, for code in no class',
      { 'Ask.cs': 'ask();\n', 'A.csproj': '', 't;id/A.Tests.csproj': '' },
    ],
    [
      'the folder that setuptools looks for',
      { 'a"]x/ask.py': '', 'pyproject.toml': '' },
    ],
  ])('gives no code when it is %s', (_, repo) => {
    for (const requirement of ['CL-GATE', 'CL-EVAL']) {
      const files = filesOf(requirement, repo);
      expect(files).toHaveLength(1);
      expect(files[0].path).toMatch(/^[^:]+:1$/);
      expect(files[0].code).toContain('There is no code here');
    }
  });

  // Rust is not here: it refuses a module file with such a name.
  it.each<[string, Files, string]>([
    ['app/señal.py', {}, 'from app.señal import ask'],
    ['app/ask².py', {}, 'import_module("app.ask²").ask'],
    [
      'ask/señal.go',
      { 'go.mod': 'module example.com/shop\n' },
      'func TestSeñalHASH(',
    ],
    // A name in Go has no vowel signs.
    [
      'ask/हिन्दी.go',
      { 'go.mod': 'module example.com/shop\n' },
      'func TestहनदHASH(',
    ],
    ['src/main/java/Señal.java', {}, 'class SeñalHASHTest {'],
    ['src/main/kotlin/señal.kt', {}, 'SeñalKt.ask('],
    ['Señal.cs', { 'Shop.csproj': '' }, 'public class SeñalHASHTests'],
    ['lib/señal.rb', {}, 'lib/señal'],
    ['src/señal².php', {}, 'final class SrcSeñalHASHTest'],
  ])('is not one with letters of any alphabet: %s', (file, project, holds) => {
    const TEXTS: Files = {
      cs: 'class Ask {}\n',
      go: 'package ask\n',
      java: 'class Ask {}\n',
      kt: 'fun ask() = 1\n',
      php: '<?php\nfunction ask() {}\n',
    };
    const repo = { [file]: TEXTS[file.split('.')[1]] ?? '', ...project };
    for (const requirement of ['CL-GATE', 'CL-EVAL'])
      expect(JSON.stringify(filesOf(requirement, repo))).not.toContain(
        'There is no code here'
      );
    const [test] = filesOf('CL-GATE', repo);
    expect(test.code.replace(/[\da-f]{8}(?=Test|\()/i, 'HASH')).toContain(
      holds
    );
  });

  it('does no harm when no command names it', () => {
    const [test, workflow] = filesOf('CL-GATE', {
      'src/A/Ask.cs': CODE,
      'My Shop.sln': '',
      'src/A/A.csproj': '',
    });
    expect(test.path).toBe('tests/A.Tests/SrcAAsk162b2b79Tests.cs');
    expect(workflow.code).toMatch(/run: dotnet test$/m);
  });
});

describe('the pull request job in another language', () => {
  const jobOf = (file: string, repo?: Files) => {
    const place = { class: 'text-generation', file, line: 1 } as const;
    const sources = repo && sourcesIn(repo);
    const job = solutionFor({
      place,
      requirement: 'CL-GATE',
      sources,
    }).files.at(-1)!;
    // Not `ci.yml`, which a project may have for something else.
    expect(job.path).toBe('.github/workflows/ai-checks.yml');
    expect(firstLine(job.code)).toMatch(/^# If this file exists, keep it/);
    return job.code;
  };

  it.each([
    ['svc', 'app/ask.py', 'pyproject.toml'],
    ['svc', 'ask/ask.go', 'go.mod'],
    ['svc', 'src/main/java/Ask.java', 'pom.xml'],
    ['svc', 'src/main/kotlin/Ask.kt', 'settings.gradle.kts'],
    ['svc', 'src/Ask.cs', 'Shop.sln'],
    ['svc', 'lib/ask.rb', 'Gemfile'],
    ['svc', 'src/Ask.php', 'composer.json'],
    ['svc', 'src/ask.rs', 'Cargo.toml'],
    // Without quotes YAML reads both as something else.
    ['null', 'app/ask.py', 'pyproject.toml'],
    ['@acme', 'src/Ask.php', 'composer.json'],
  ])('runs its commands in %s, for %s beside %s', (folder, own, project) => {
    const file = `${folder}/${own}`;
    const code = jobOf(file, { [file]: '', [`${folder}/${project}`]: '' });
    const [checkout, ...steps] = parseYaml(code).jobs.checks.steps;
    expect(checkout.uses).toMatch(/^actions\/checkout@v\d+$/);
    expect(steps.at(-1).run).toMatch(/\w/);
    // GitHub refuses a folder for a step that runs an action.
    for (const step of steps)
      expect(step['working-directory']).toBe(step.run ? folder : undefined);
    expect(code).not.toContain('# The steps have to run');
  });

  // The last one alone finds no language and no packages there.
  it.each(['src/ask.ts', 'app/ask.py', 'src/Ask.php'])(
    'says for %s that another workflow needs all of its steps',
    (file) => {
      const code = jobOf(file, { [file]: '' });
      expect(parseYaml(code).jobs.checks.steps.length).toBeGreaterThan(2);
      expect(code).toContain(
        '# Another workflow runs on pull requests already? Add the steps after the checkout to it.\n'
      );
    }
  );

  it('says what it does not know when nobody gives it the project files', () => {
    expect(jobOf('svc/app/ask.py')).toMatch(/^# .*working-directory: "/m);
  });
});

it.each([
  ['src/main/java/Ask.java', 'class Ask {}\n', 'pom.xml', '<!--'],
  ['src/main/java/Ask.java', 'class Ask {}\n', 'pom.xml', '<exclusion>'],
  ['src/main/java/Ask.java', 'class Ask {}\n', 'build.gradle', 'exclude '],
  [
    'src/main/kotlin/Ask.kt',
    'fun ask() = 1\n',
    'pom.xml',
    '<testSourceDirectory>',
  ],
  ['Ask.cs', 'class Ask {}\n', 'All.Tests.csproj', '<ProjectReference '],
])(
  'ends within 2 seconds for %s with a hostile 1 MB project file',
  (file, code, project, part) => {
    const text = part.repeat(1_000_000 / part.length);
    const sources = sourcesIn({
      [file]: code,
      'App.csproj': '',
      [project]: text,
    });
    const started = Date.now();
    solutionFor({
      place: { class: 'text-generation', file, line: 1 },
      requirement: 'CL-GATE',
      sources,
    });
    expect(Date.now() - started).toBeLessThan(2_000);
  }
);

it('a recipe does not read the files of the other calls again', () => {
  const calls = Array.from({ length: 300 }, (_, i) => `m${i}/ask.go`);
  const sources = [
    { file: 'go.mod', text: 'module example.com/shop\n' },
    ...calls.map((file) => ({ file, text: go.code })),
  ];
  const started = process.cpuUsage();
  for (const file of calls) {
    const place = { class: 'text-generation', file, line: 3 } as const;
    const { files } = solutionFor({ place, requirement: 'CL-EVAL', sources });
    expect(files[1].code).toContain(
      `"example.com/shop/${file.replace('/ask.go', '')}"`
    );
  }
  const { user, system } = process.cpuUsage(started);
  expect((user + system) / 1000).toBeLessThan(3_000);
});
