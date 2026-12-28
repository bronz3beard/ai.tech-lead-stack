import { parseSource } from '../ast';
import {
  evalControls,
  evalNotes,
  promptTypeControls,
  testControls,
  typeControls,
  typeNotes,
} from '../detect-controls';
import { evalDoubts, evalRuns, JUDGE_KEY } from '../eval-runs';
import { importGraph } from '../import-graph';
import type { TouchpointClass } from '../inventory-schema';
import type { Manifest } from '../package-scripts';
import { SCHEMAS } from './fixtures/inputs';

const graph = importGraph(
  [
    ['src/__tests__/chat.test.ts', "import { x } from '../mid';"],
    ['src/mid.ts', "import { chat } from './chat.js';"],
    ['src/chat.ts', ''],
    ['src/other.ts', ''],
    ['scripts/eval.ts', "import '../src/mid';"],
    ['scripts/judge.ts', ''],
    ['scripts/unrelated.test.ts', ''],
  ].map(([path, text]) => parseSource({ path, text }))
);
const tp = (file: string, cls: TouchpointClass = 'text-generation') => ({
  id: `${file}#generateText:1`,
  file,
  class: cls,
});
const touchpoints = [
  tp('src/chat.ts'),
  tp('src/other.ts'),
  tp('scripts/judge.ts', 'structured-output'),
];
const manifests: Manifest[] = [
  {
    dir: '',
    scripts: {
      'reflexion:eval': 'pnpm --filter core run reflexion:eval',
      eval: 'tsx scripts/eval.ts',
      'judge:audit': 'tsx scripts/judge.ts',
      evaluate: 'tsx scripts/other.ts',
    },
  },
];

const evals = evalRuns({ manifests });
const judgeFiles = (input: Parameters<typeof evalRuns>[0]) =>
  evalRuns({ key: JUDGE_KEY, ...input }).flatMap((run) => run.entries);

describe('testControls', () => {
  it('attaches a test to every touchpoint whose file it reaches, two hops away', () => {
    expect(
      testControls({
        touchpoints,
        graph,
        tests: ['scripts/unrelated.test.ts', 'src/__tests__/chat.test.ts'],
        sources: new Map(),
        mocks: new Map(),
      })
    ).toEqual([
      {
        id: 'CL-TEST:src/__tests__/chat.test.ts',
        rung: 'CL-TEST',
        file: 'src/__tests__/chat.test.ts',
        evidence: 'imports src/chat.ts',
        attachedTo: ['src/chat.ts#generateText:1'],
      },
    ]);
  });
});

describe('evalControls', () => {
  it('attaches an eval script whose entry reaches the touchpoint file', () => {
    expect(
      evalControls({ touchpoints, graph, evals, sources: new Map() })
    ).toEqual([
      {
        id: 'CL-EVAL:package.json:eval',
        rung: 'CL-EVAL',
        file: 'package.json',
        evidence: '"eval" runs scripts/eval.ts',
        attachedTo: ['src/chat.ts#generateText:1'],
      },
    ]);
  });

  it('gives no CL-EVAL to a touchpoint inside the eval entry itself', () => {
    const own = [tp('scripts/eval.ts')];
    expect(
      evalControls({
        touchpoints: own,
        graph,
        evals,
        sources: new Map(),
      })[0].attachedTo
    ).toEqual([]);
  });
});

describe('evalRuns', () => {
  it('lists the entry files of eval and audit scripts', () => {
    expect(judgeFiles({ manifests })).toEqual([
      'scripts/eval.ts',
      'scripts/judge.ts',
    ]);
  });
});

describe('typeControls', () => {
  const sf = parseSource({
    path: 'src/t.ts',
    text: `async function a(model) {
  const { output } = await generateText({ model });
  return Schema.safeParse(output.data);
}
async function b(model) {
  const r = await generateText({ model });
  const go = () => Schema.parse(r);
  return Other.parse(config);
}
async function c(model) {
  const result = await generateText({ model });
  if (model) { const result = config; Schema.parse(result); }
}
async function d(model) {
  if (model) { var v = await generateText({ model }); }
  return Schema.parse(v);
}
async function e(model) {
  class K { static { var w = 2; } }
  if (model) { var w = await generateText({ model }); }
  return Schema.parse(w);
}${SCHEMAS}`,
  });
  const sources = new Map([[sf.fileName, sf]]);
  const at = (line: number, patch: object = {}) => ({
    id: `src/t.ts#generateText:${line}`,
    file: 'src/t.ts',
    line,
    callee: 'generateText',
    class: 'text-generation' as TouchpointClass,
    usesSchema: false,
    ...patch,
  });

  it('finds a schema key on structured output and a parse of the result', () => {
    const found = typeControls({
      touchpoints: [
        at(2),
        at(6, { class: 'structured-output', usesSchema: true }),
      ],
      sources,
    });
    expect(found.map((c) => `${c.id} ${c.evidence} ${c.attachedTo}`)).toEqual([
      'CL-TYPE:src/t.ts#generateText:2 safeParse of the result at line 3 src/t.ts#generateText:2',
      'CL-TYPE:src/t.ts#generateText:6 schema key at the call src/t.ts#generateText:6',
    ]);
  });

  it('finds a parse of a var result declared in a nested block (function scope)', () => {
    expect(
      typeControls({ touchpoints: [at(15)], sources }).map((c) => c.evidence)
    ).toEqual(['parse of the result at line 16']);
    const skipsStatic = typeControls({ touchpoints: [at(20)], sources });
    expect(skipsStatic.map((c) => c.evidence)).toEqual([
      'parse of the result at line 21',
    ]);
  });

  it('ignores a parse in a nested callback, of another value, or of a shadowing local', () => {
    expect(typeControls({ touchpoints: [at(6), at(11)], sources })).toEqual([]);
  });
});

describe('typeControls: what counts as a check of the shape', () => {
  /** The evidence for one `generateText` call followed by `after`. */
  const evidence = (after: string) => {
    const text = `async function f(model) {
  const r = await generateText({ model });
  ${after}
}${SCHEMAS}`;
    const file = 'src/p.ts';
    const call = {
      id: `${file}#generateText:1`,
      file,
      line: 2,
      callee: 'generateText',
      class: 'text-generation' as TouchpointClass,
      usesSchema: false,
    };
    const sources = new Map([[file, parseSource({ path: file, text })]]);
    return typeControls({ touchpoints: [call], sources }).map(
      (c) => c.evidence
    );
  };

  it.each([
    'return JSON.parse(r.text);',
    'return new Date(Date.parse(r.text));',
    'return YAML.parse(r.text);',
    'return z.string().parse(r.text);',
    'return z.any().parse(JSON.parse(r.text));',
    'return other.parse(JSON.parse(r.text));',
    "const { url } = require('./schemas'); return url.parse(r.text);",
    'const data = JSON.parse(r.text); return data;',
    'return Schema.parse(JSON.parse(config));',
    'return Schema.parse(JSON.stringify(other));',
    'let d = r.text; d = other; return Schema.parse(d);',
    'const d = d.x; return Schema.parse(d);',
    'return Schema.parse(r.text && config);',
    'Schema.safeParse(r.text); return r.text;',
    'const ok = Schema.safeParse(r.text); return r.text;',
    "const yaml = require('yaml'); return yaml.parse(r.text);",
    "var qs = require('qs'); return qs.parse(r.text);",
    "const qs = (await import('qs')).default; return qs.parse(r.text);",
    'const data = JSON.parse(r.text); Schema.parse(data.id); return data.name;',
    'const data = JSON.parse(r.text); show(data); return Schema.parse(data);',
    'const { usage: u } = r; Schema.parse(u); return r.text;',
  ])('no: %s', (after) => {
    expect(evidence(after)).toEqual([]);
  });

  it.each([
    'return Schema.parse(JSON.parse(r.output_text));',
    'const data = JSON.parse(r.text); return Schema.safeParse(data);',
    'return Schema.parse(r.choices[0]!.message.content);',
    'return Schema.parse(JSON.parse(r.text.trim() as string));',
    'return Schema.parse(r.text && JSON.parse(r.text));',
    'const url = z.object({}); return url.parse(r.text);',
    'const String = other; return Schema.parse(String(r.text));',
    'return Schema.parse(JSON.parse(String(r.text)));',
    'return Schema.parseAsync(JSON.parse(r.text));',
    'const a = await Schema.safeParseAsync(r.text); return a.data;',
    'let d = r.text; return Schema.parse(d);',
    'const data = JSON.parse(r.text); return Schema.parse(data.items);',
    'const { items } = JSON.parse(r.text); return Schema.parse(items);',
    'const data = JSON.parse(r.text); logger.debug({ data }); return Schema.parse(data);',
  ])('yes: %s', (after) => {
    expect(evidence(after)).toEqual([
      expect.stringMatching(
        /^(parse|safeParse)(Async)? of the result at line 3$/
      ),
    ]);
  });
});

describe('promptTypeControls', () => {
  const skill = tp('.ai/skills/s.md', 'prompt');
  const agent = tp('.claude/agents/a.md', 'prompt');
  const scripts = {
    'validate:skills': 'bash scripts/validate-skills.sh',
    'check:other': 'node scripts/other.mjs .claude',
    'build:skills': 'node scripts/build.mjs .claude/agents',
  };

  it('attaches a validate script whose .sh file names the prompt folder', () => {
    const found = promptTypeControls({
      touchpoints: [skill, agent, tp('src/x.ts')],
      manifests: [{ dir: '', scripts }],
      shellTexts: new Map([
        ['scripts/validate-skills.sh', 'for f in .ai/skills/*.md'],
      ]),
    });
    expect(
      found.map((c) => `${c.id}|${c.file}|${c.evidence}|${c.attachedTo}`)
    ).toEqual([
      'CL-TYPE:package.json:validate:skills|package.json|"validate:skills" checks .ai/skills|.ai/skills/s.md#generateText:1',
    ]);
  });

  it.each<[string, string[]]>([
    ['v .ai/skills/*.md', ['s']],
    ['v "$(pwd)/.ai/skills"', ['s']],
    ['DIR=../../.ai/skills v', ['s']],
    ['v .ai/skills/s.md', ['s']],
    ['v .ai/skills/t.md', []],
    ['v .ai/skills-archive', []],
    ['v packages/a/.ai/skills', []],
    ['v .claude/skills/*/SKILL.md', ['c']],
    ['v .claude/skills/other/SKILL.md', []],
    ['# not .ai/skills', []],
  ])('the script %s checks %j', (text, expected) => {
    const found = promptTypeControls({
      touchpoints: [
        { ...skill, id: 's' },
        { ...tp('.claude/skills/c/SKILL.md', 'prompt'), id: 'c' },
      ],
      manifests: [{ dir: '', scripts: { validate: text } }],
      shellTexts: new Map(),
    });
    expect(found.flatMap((c) => c.attachedTo)).toEqual(expected);
  });
});

describe('evalControls for prompts', () => {
  /** The notes for prompts when only `sources` are there. */
  const notesOf = (
    input: Pick<Parameters<typeof evalNotes>[0], 'touchpoints' | 'sources'>
  ) => {
    const repository = {
      manifests: [{ dir: '', scripts: { eval: 'tsx scripts/eval.ts' } }],
      sources: input.sources,
    };
    const found = evalRuns(repository);
    const doubts = evalDoubts({ evals: found, ...repository });
    return evalNotes({ ...input, evals: found, doubts, users: new Map() });
  };

  it('attaches a prompt whose folder and name the eval entry has in strings', () => {
    const entry = parseSource({
      path: 'scripts/eval.ts',
      text: "const file = path.join(root, '.ai/skills', 's.md');",
    });
    const [control] = evalControls({
      touchpoints: [
        tp('.ai/skills/s.md', 'prompt'),
        tp('.claude/agents/a.md', 'prompt'),
      ],
      graph,
      evals,
      sources: new Map([[entry.fileName, entry]]),
    });
    expect(control.attachedTo).toEqual(['.ai/skills/s.md#generateText:1']);
  });

  it.each([
    ['its path', ["'.ai/skills/s.md'"], 'met'],
    ['its path in parts', ["join('.ai', 'skills', 's.md')"], 'met'],
    ['its name without .md', ["'.ai/skills'", "'s'"], 'met'],
    ['its folder', ["'.ai/skills'"], 'unknown'],
    ['its folder in parts', ["join(root, '.ai', 'skills')"], 'unknown'],
    ['a glob of its folder', ["'.ai/skills/*.md'"], 'unknown'],
    ['its name inside a sentence', ["'.ai/skills'", "'read s now'"], 'unknown'],
    ['another prompt by its path', ["'.ai/skills/other.md'"], 'none'],
    [
      'another prompt here and one of its name elsewhere',
      ["'.ai/skills/other.md'", "'.ai/hr-skills/s.md'"],
      'none',
    ],
    ['its name alone', ["'s.md'"], 'none'],
    ['its path from a subfolder', ["'../../.ai/skills/s.md'"], 'met'],
    ['its path below a variable', ["'$ROOT/.ai/skills/s.md'"], 'met'],
    ['its path at the end', ["'run --skill .ai/skills/s.md'"], 'met'],
    ['its path in a text', ["'run .ai/skills/s.md twice'"], 'unknown'],
    ['another path in a text', ["'run .ai/skills/other.md twice'"], 'none'],
    ['its folder in a text', ["'ls --dir=.ai/skills | sort'"], 'unknown'],
    [
      'its name in the path of a case',
      ["'.ai/skills'", "'cases/s/1.json'"],
      'unknown',
    ],
    ['the path in a package', ["'packages/a/.ai/skills/s.md'"], 'none'],
    [
      'the path in a package, in parts',
      ["join('packages/a', '.ai/skills', 's.md')"],
      'none',
    ],
    ['a longer folder name', ["'.ai/skills-archive/s.md'"], 'none'],
    ['a file below its folder', ["'.ai/skills/old/s.md'"], 'none'],
  ])('an entry that names %s', (_label, strings, expected) => {
    const path = 'scripts/eval.ts';
    const text = `read(${strings.join(', ')});`;
    const input = {
      touchpoints: [{ ...tp('.ai/skills/s.md', 'prompt'), id: 's' }],
      evals,
      sources: new Map([[path, parseSource({ path, text })]]),
    };
    const [control] = evalControls({ ...input, graph });
    const notes = notesOf(input);
    expect(control.attachedTo).toEqual(expected === 'met' ? ['s'] : []);
    expect(notes).toEqual(
      expected === 'unknown'
        ? [
            {
              touchpointId: 's',
              rung: 'CL-EVAL',
              state: 'unknown',
              evidence: [path],
            },
          ]
        : []
    );
  });

  it.each<[string, string, 'met' | 'unknown' | 'none']>([
    ['its path', "'.claude/skills/s/SKILL.md'", 'met'],
    ['its folder', "'.claude/skills/s'", 'met'],
    ['its files', "'.claude/skills/s/*.md'", 'met'],
    ['its name in the folder of all', "'.claude/skills', 's'", 'met'],
    ['the folder of all', "'.claude/skills'", 'unknown'],
    ['a glob of all', "'.claude/skills/*/SKILL.md'", 'unknown'],
    ['another skill', "'.claude/skills/t/SKILL.md'", 'none'],
    ['a file next to it', "'.claude/skills/s/cases.json'", 'none'],
  ])('a skill with its own folder: %s', (_label, strings, expected) => {
    const path = 'scripts/eval.ts';
    const input = {
      touchpoints: [{ ...tp('.claude/skills/s/SKILL.md', 'prompt'), id: 's' }],
      evals,
      sources: new Map([
        [path, parseSource({ path, text: `read(${strings});` })],
      ]),
    };
    const [control] = evalControls({ ...input, graph });
    expect(control.attachedTo).toEqual(expected === 'met' ? ['s'] : []);
    expect(notesOf(input).length).toBe(expected === 'unknown' ? 1 : 0);
  });

  it('stays fast with very many prompts and strings', () => {
    const path = 'scripts/eval.ts';
    const strings = Array.from({ length: 40_000 }, (_, i) => `'.ai/x/${i}.md'`);
    const input = {
      touchpoints: strings.map((_, i) => tp(`.ai/skills/${i}.md`, 'prompt')),
      evals,
      sources: new Map([
        [path, parseSource({ path, text: `[${strings.join()}]` })],
      ]),
    };
    const started = process.cpuUsage();
    expect(evalControls({ ...input, graph })[0].attachedTo).toEqual([]);
    const { user, system } = process.cpuUsage(started);
    // Not the time on the clock: other programs may keep the machine busy.
    expect((user + system) / 1000).toBeLessThan(2_000);
  });

  it.each([
    ['a constant', "import { DIR } from './n';", ['s']],
    ['a renamed constant', "import { DIR as D } from './n';", ['s']],
    ['a list', "import { DIRS } from './n';", ['s']],
    ['another constant of that file', "import { OTHER } from './n';", []],
    ['a constant of a package', "import { DIR } from 'n';", []],
  ])('reads the imported folder: %s', (_label, text, expected) => {
    const files = {
      'scripts/eval.ts': `${text}\nread('s.md');\n`,
      'scripts/n.ts':
        "export const DIR = '.ai/skills';\nexport const DIRS = [{ dir: '.ai/skills' }];\nexport const OTHER = 'x';\n",
    };
    const [control] = evalControls({
      touchpoints: [{ ...tp('.ai/skills/s.md', 'prompt'), id: 's' }],
      graph,
      evals,
      sources: new Map(
        Object.entries(files).map(([path, text]) => [
          path,
          parseSource({ path, text }),
        ])
      ),
    });
    expect(control.attachedTo).toEqual(expected);
  });
});

describe('a root script that runs a package script with --filter', () => {
  const filtered: Manifest[] = [
    {
      dir: '',
      scripts: {
        'tutor:eval': 'pnpm --filter shop run tutor:eval',
        'tutor:audit': 'pnpm --filter shop run tutor:audit',
      },
    },
    {
      dir: 'apps/shop',
      scripts: {
        'tutor:eval': 'tsx scripts/tutor-eval.ts',
        'tutor:audit': 'tsx scripts/tutor-audit.ts',
      },
    },
  ];

  it("is covered by the package's own manifest: one control, both judge files", () => {
    const controls = evalControls({
      touchpoints: [],
      graph,
      evals: evalRuns({ manifests: filtered }),
      sources: new Map(),
    });
    expect(controls.map((c) => c.id)).toEqual([
      'CL-EVAL:apps/shop/package.json:tutor:eval',
    ]);
    expect(judgeFiles({ manifests: filtered }).sort()).toEqual([
      'apps/shop/scripts/tutor-audit.ts',
      'apps/shop/scripts/tutor-eval.ts',
    ]);
  });
});

describe('an agent command', () => {
  /** What is found for the command on line 2. */
  const found = (body: string) => {
    const text = `import { execFileSync, spawn, spawnSync } from 'node:child_process';\n${body}${SCHEMAS}`;
    const sf = parseSource({ path: 'a.ts', text });
    const of = {
      touchpoints: [
        {
          id: 'a.ts#agent-cli:codex:1',
          file: 'a.ts',
          line: 2,
          callee: 'codex',
          class: 'agent-cli' as TouchpointClass,
          usesSchema: false,
        },
      ],
      sources: new Map([[sf.fileName, sf]]),
    };
    return [
      ...typeControls(of).map((c) => c.evidence),
      ...typeNotes(of).map((n) => `${n.rung} ${n.state} ${n.evidence}`),
    ];
  };
  const ARGV = "const argv = ['codex', 'exec', q];";
  const NOTE = ['CL-TYPE unknown a.ts:2'];

  it.each<[string, string, string[]]>([
    [
      'parsed',
      `${ARGV}\nS.parse(JSON.parse(spawnSync(argv[0], argv.slice(1)).stdout));`,
      ['parse of the result at line 3'],
    ],
    [
      'parsed, taken apart',
      "const [bin, ...rest] = ['codex', 'exec', q];\nconst out = cp.execFileSync(bin, rest);\ngo(S.safeParse(out));",
      ['safeParse of the result at line 4'],
    ],
    [
      'the array in the call',
      "const r = run(['codex', 'exec', q]);\nS.parse(r);",
      NOTE,
    ],
    [
      'not parsed',
      `${ARGV}\nconsole.log(spawnSync(argv[0], argv.slice(1)).stdout);`,
      NOTE,
    ],
    [
      'one of two runs parsed',
      `${ARGV}\nspawnSync(argv[0], argv.slice(1));\nS.parse(spawnSync(argv[0], argv.slice(1)).stdout);`,
      NOTE,
    ],
    [
      'read as JSON, without a check',
      `${ARGV}\nconst r = JSON.parse(spawnSync(argv[0], argv.slice(1)).stdout);`,
      [],
    ],
    [
      'one of two runs read as JSON, without a check',
      `${ARGV}\nJSON.parse(spawnSync(argv[0], argv.slice(1)).stdout);\nS.parse(JSON.parse(spawnSync(argv[0], argv.slice(1)).stdout));`,
      [],
    ],
    [
      'run by its name, parsed',
      "const { stdout } = await execa('codex', ['exec', q]);\nS.parse(JSON.parse(stdout));",
      ['parse of the result at line 3'],
    ],
    [
      'run by its name, read as JSON without a check',
      "const out = execFileSync('codex', ['exec', q]);\nreturn JSON.parse(out);",
      [],
    ],
    [
      'run by its name, read through events',
      "const p = spawn('codex', ['exec', q]);\np.stdout.on('data', (d) => S.parse(d));",
      NOTE,
    ],
    ['run after `$`', 'await $`codex exec ${q}`;', NOTE],
    [
      'read through events',
      `${ARGV}\nspawn(argv[0], argv.slice(1)).stdout.on('data', f);`,
      NOTE,
    ],
    [
      'run in another function',
      `${ARGV}\nconst go = () => spawnSync(argv[0], argv.slice(1));`,
      NOTE,
    ],
    [
      'another array runs',
      `${ARGV}\nspawnSync(other[0], other.slice(1));`,
      NOTE,
    ],
    [
      'a property',
      "const o = { argv: ['codex', 'exec', q] };\nspawnSync(o.argv[0]);",
      NOTE,
    ],
  ])('%s', (_label, body, expected) => {
    expect(found(body)).toEqual(expected);
  });
});

describe('generated text', () => {
  /** The notes for the call on line 2. */
  const found = (body: string) => {
    const text = `async function go(model, q) {\n  const { text } = await generateText({ model, prompt: q });\n  ${body}\n}${SCHEMAS}`;
    const sf = parseSource({ path: 'a.ts', text });
    const at = (file: string) => ({
      id: `${file}#generateText:1`,
      file,
      line: 2,
      callee: 'generateText',
      class: 'text-generation' as TouchpointClass,
      usesSchema: false,
    });
    return typeNotes({
      touchpoints: [at('a.ts'), at('not-parsed.py')],
      sources: new Map([[sf.fileName, sf]]),
    }).map((n) => `${n.rung} ${n.state} ${n.evidence}`);
  };
  const NOTE = ['CL-TYPE unknown a.ts:2'];

  it.each<[string, string, string[]]>([
    ['only returned', 'return text;', NOTE],
    ['given to another function', 'return read(text);', NOTE],
    ['read as JSON', 'return JSON.parse(text);', []],
    [
      'read as JSON under a name',
      "const t = text.trim();\n  return JSON.parse(t || '{}').id;",
      [],
    ],
    ['read as JSON', 'return JSON.parse(text);', []],
    ['read as YAML', 'return yaml.parse(text);', NOTE],
    ['another value read as JSON', 'JSON.parse(q);\n  return text;', NOTE],
    ['checked', 'return S.parse(JSON.parse(text));', []],
    [
      'checked in part, and used',
      'const data = JSON.parse(text);\n  S.parse(data.id);\n  return data.name;',
      NOTE,
    ],
    [
      'given to another function, then checked',
      'const data = JSON.parse(text);\n  show(data);\n  return S.parse(data);',
      NOTE,
    ],
  ])('%s', (_label, body, expected) => {
    expect(found(body)).toEqual(expected);
  });
});
