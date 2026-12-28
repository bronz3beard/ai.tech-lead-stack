import path from 'node:path';

import { buildSteps } from '../build-steps';
import { unseenChecks } from '../gap-groups';
import { buildGraph } from '../graph';
import type { ProjectFiles } from '../project-files';
import { renderReport } from '../report';
import { solutionFor } from '../solutions';
import type { Files } from './fixtures/graph-of';
import { ladderV1, touchpoint } from './fixtures/inputs';

type Over = Parameters<typeof touchpoint>[0];
const at = (file: string, over: Over = {}) =>
  touchpoint({ id: file, file, ...over });

/** Four kinds of code, two languages and three prompts; `p/a.md` may have an
 * eval. No place has a control. */
const places = [
  at('s/one.ts', { class: 'mcp-tool-surface', line: 7 }),
  at('s/two.mjs', { class: 'mcp-tool-surface', line: 9 }),
  at('s/other.go', { class: 'mcp-tool-surface' }),
  at('src/chat.ts'),
  at('src/local.ts', {
    provider: { ...touchpoint().provider, locality: 'local' },
  }),
  at('src/vector.ts', {
    class: 'embedding',
    provider: { ...touchpoint().provider, locality: 'local' },
  }),
  ...['p/a.md', 'p/b.md', 'q/SKILL.md'].map((f) => at(f, { class: 'prompt' })),
];
const handlers = [1, 2, 3, 4, 5].map((n) => `tool${n} s/tools.ts:${n}`);
const input: Parameters<typeof buildGraph>[0] = {
  generatedAt: '2026-12-24T00:00:00.000Z',
  inventory: { mode: 'script-only', stack: [], filesRead: 1 },
  ladder: ladderV1,
  touchpoints: places,
  controls: [],
  checks: [],
  sources: [],
  findings: [],
  aiImpact: null,
  retroEntries: [],
  problems: [],
  unseenPrompts: new Set<string>(),
  notes: [
    {
      touchpointId: 'p/a.md',
      rung: 'CL-EVAL',
      state: 'unknown',
      evidence: ['evals/all.mjs'],
    },
    {
      touchpointId: 's/one.ts',
      rung: 'CL-TYPE',
      state: 'absent',
      evidence: handlers,
    },
  ],
};
const graph = buildGraph(input);
const { steps } = buildSteps(graph);
const kinds = new Map([['CL-TYPE', 'computational-guide']] as const);
const report = renderReport({ graph, kinds });
/** The anchor GitHub and editors give a heading. */
const anchorOf = (heading: string) =>
  heading
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/ /g, '-');
const between = (from: string, to: string) =>
  report.slice(report.indexOf(from), report.indexOf(to));

describe('buildSteps', () => {
  it('has each recipe once, with every gap and unknown check of the graph', () => {
    const headings = steps.map((s) => s.heading);
    expect(new Set(headings).size).toBe(headings.length);
    const missing = steps.flatMap((s) => s.missing);
    expect(missing).toHaveLength(graph.gaps.length);
    const unproven = steps.flatMap((s) => s.unproven);
    expect(unproven).toHaveLength(
      graph.touchpoints.flatMap(unseenChecks).length
    );
  });

  it('shares a recipe between TypeScript and JavaScript, not with another language', () => {
    const title = 'Check the tool arguments with a schema';
    const own = steps.filter((s) => s.heading.startsWith(title));
    expect(own.map((s) => s.missing.map((t) => t.file))).toEqual([
      ['s/one.ts', 's/two.mjs'],
      [],
    ]);
    expect(own[1].unproven.map((t) => t.file)).toEqual(['s/other.go']);
    expect(own[0].heading).not.toBe(own[1].heading);
  });

  it('tells apart two recipes with one title by kind and language', () => {
    const title = 'Test this file on every pull request';
    expect(
      steps.map((s) => s.heading).filter((h) => h.startsWith(title))
    ).toEqual([
      `${title} (tools for an AI, free text answer, text turned into numbers, TypeScript/JavaScript)`,
      // The import and the name of a test are others for `s/two.mjs`.
      `${title} (tools for an AI, TypeScript/JavaScript)`,
      `${title} (tools for an AI, .go)`,
    ]);
  });
});

describe('the report', () => {
  it('links every entry, eval and unknown check to a recipe that is there', () => {
    const anchors = report
      .split('\n')
      .filter((l) => /^##+ /.test(l))
      .map((l) => anchorOf(l.replace(/^#+ /, '')));
    expect(new Set(anchors).size).toBe(anchors.length);
    const links = [...report.matchAll(/\]\(#([^)]*)\)/g)].map((m) => m[1]);
    expect(links.filter((l) => !anchors.includes(l))).toEqual([]);
    const fixes = report.split('\n').filter((l) => l.startsWith('   Fix: '));
    expect(fixes).toHaveLength(10);
    expect(fixes.every((l) => /\]\(#[^)]+\)$/.test(l))).toBe(true);
    for (const [from, to] of [
      ['## Evals to add', '## Could not tell'],
      ['## Could not tell', '## How to build each one'],
    ]) {
      const rows = between(from, to).split('\n').slice(2);
      const cells = rows.filter((l) => /^\| (?:\[|[a-z ]+\(`)/.test(l));
      expect(cells.length).toBeGreaterThan(0);
      expect(cells.every((l) => l.includes('](#'))).toBe(true);
    }
  });

  it('gives the places, the code for the first one, and when it is done', () => {
    const sections = report.split('\n### ');
    const text = sections.find((s) =>
      s.startsWith(
        'Check the tool arguments with a schema (TypeScript/JavaScript)\n'
      )
    )!;
    expect(text).toContain('Missing at `s`: `one.ts:7`, `two.mjs:9`.');
    // The entry shows the first few of these; here is the whole list.
    expect(text).toContain(
      `Found without it: ${handlers.map((h) => `\`${h}\``).join(', ')}.`
    );
    expect(text).toMatch(/`s\/one\.ts:7`:\n\n```ts\n[^]+\n```\n/);
    expect(text).toContain('Done when: A call with a wrong type');
    const prompts = report.slice(
      report.indexOf(
        '### Add an eval script whose entry file names this prompt file and checks reference cases'
      )
    );
    expect(prompts).toContain('Missing at `p`: `b.md:1`; `q`: `SKILL.md:1`.');
    expect(prompts).toContain('Not proven at `p`: `a.md:1`.');
  });
});

const isManifest = (file: string) =>
  path.posix.basename(file) === 'package.json';
/** What the script reads of a repository that holds `files`. */
const projectOf = (files: Files): ProjectFiles => {
  const all = Object.entries(files).map(([file, text]) => ({ file, text }));
  return {
    sources: all.filter((f) => !isManifest(f.file)),
    manifests: all
      .filter((f) => isManifest(f.file))
      .map(({ file, text }) => ({
        dir: path.posix.dirname(file).replace(/^\.$/, ''),
        scripts: JSON.parse(text) as Record<string, string>,
      })),
  };
};
/** The report on a repository with one call in line 3 of each file in `calls`. */
const reportOn = (
  files: Files,
  calls: readonly string[],
  over: Over[] = []
) => {
  const touchpoints = calls.map((file, i) =>
    at(file, { id: `${file}#ask:${i}`, line: 3, ...over[i] })
  );
  const graph = buildGraph({ ...input, touchpoints, notes: [] });
  const project = projectOf(files);
  const text = renderReport({ graph, kinds, project });
  return { graph, project, text, ...buildSteps(graph, project) };
};
type Step = ReturnType<typeof buildSteps>['steps'][number];
const placesOf = (step: Step) => [...step.missing, ...step.unproven];
/** The files that share the code for one check. */
const shared = (all: readonly Step[], requirement: string) =>
  all
    .filter((s) => s.requirement === requirement)
    .map((s) => placesOf(s).map((p) => p.file));

const java = (own: string, name: string) =>
  `package ${own};\nclass ${name} {\n  String ask(String prompt) { return client.chat(prompt); }\n}\n`;
const go = (own: string) =>
  `package ${own}\n\nfunc Ask(prompt string) string { return client.Chat(prompt) }\n`;
const POM = '<project><artifactId>junit-jupiter</artifactId></project>';
const JUNIT4 = '<project><groupId>junit</groupId></project>';
const TS =
  "import { generateText } from 'ai';\n\nexport const ask = () => generateText({});\n";
const RUNS_ALL = '{"test":"jest"}';

/** What is in the repository, and the files that can share their code. */
const PROJECTS: [
  what: string,
  requirement: string,
  files: Files,
  shared: string[][],
][] = [
  [
    'classes of other names, packages and modules of one build',
    'CL-EVAL',
    {
      'pom.xml': POM,
      'a/src/main/java/shop/Ask.java': java('shop', 'Ask'),
      'b/src/main/java/com/acme/pay/Client.java': java(
        'com.acme.pay',
        'Client'
      ),
    },
    [
      [
        'a/src/main/java/shop/Ask.java',
        'b/src/main/java/com/acme/pay/Client.java',
      ],
    ],
  ],
  [
    'one build of Maven and one of Gradle',
    'CL-GATE',
    {
      'a/pom.xml': POM,
      'a/src/main/java/shop/Ask.java': java('shop', 'Ask'),
      'b/build.gradle':
        "testImplementation 'org.junit.jupiter:junit-jupiter:5.14.0'",
      'b/src/main/java/shop/Ask.java': java('shop', 'Ask'),
    },
    [['a/src/main/java/shop/Ask.java'], ['b/src/main/java/shop/Ask.java']],
  ],
  [
    'JUnit 4 in one of two builds',
    'CL-GATE',
    {
      'a/pom.xml': POM,
      'a/src/main/java/shop/Ask.java': java('shop', 'Ask'),
      'b/pom.xml': JUNIT4,
      'b/src/main/java/shop/Ask.java': java('shop', 'Ask'),
      'c/pom.xml': POM,
      'c/src/main/java/shop/Client.java': java('shop', 'Client'),
    },
    [
      ['a/src/main/java/shop/Ask.java', 'c/src/main/java/shop/Client.java'],
      ['b/src/main/java/shop/Ask.java'],
    ],
  ],
  [
    'a class and an object of Kotlin',
    'CL-GATE',
    {
      'pom.xml': POM,
      'src/main/kotlin/A.kt': 'class A {\n  val x = 1\n  fun ask() = 1\n}\n',
      'src/main/kotlin/B.kt': 'object B {\n  val x = 1\n  fun ask() = 1\n}\n',
      'src/main/kotlin/C.kt': 'class C {\n  val x = 1\n  fun ask() = 1\n}\n',
    },
    [
      ['src/main/kotlin/A.kt', 'src/main/kotlin/C.kt'],
      ['src/main/kotlin/B.kt'],
    ],
  ],
  [
    'two Go modules, and a program that no other can import',
    'CL-EVAL',
    {
      'pay/go.mod': 'module example.com/pay\n',
      'pay/ask/ask.go': go('ask'),
      'pay/main.go': go('main'),
      'shop/go.mod': 'module example.com/shop\n',
      'shop/chat/client.go': go('chat'),
    },
    [['pay/ask/ask.go', 'shop/chat/client.go'], ['pay/main.go']],
  ],
  [
    'two ways to install a Python project',
    'CL-GATE',
    {
      'a/requirements.txt': 'openai\n',
      'a/app/ask.py': 'def ask(prompt):\n    pass\n',
      'a/app/deep/chat.py': 'def ask(prompt):\n    pass\n',
      'b/pyproject.toml': '[project]\n',
      'b/app/ask.py': 'def ask(prompt):\n    pass\n',
    },
    [['a/app/ask.py', 'a/app/deep/chat.py'], ['b/app/ask.py']],
  ],
  [
    'a package that runs only some tests, and one that runs none',
    'CL-GATE',
    {
      'a/package.json': RUNS_ALL,
      'a/src/ask.ts': TS,
      'a/src/deep/chat.tsx': TS,
      'b/package.json': '{"test":"jest tests/"}',
      'b/src/ask.ts': TS,
      'c/package.json': '{}',
      'c/src/ask.ts': TS,
    },
    [
      ['a/src/ask.ts', 'a/src/deep/chat.tsx'],
      ['b/src/ask.ts'],
      ['c/src/ask.ts'],
    ],
  ],
  [
    'a package in the first folder and one below it',
    'CL-GATE',
    {
      'package.json': RUNS_ALL,
      'ask.ts': TS,
      'web/package.json': RUNS_ALL,
      'web/ask.ts': TS,
    },
    [['ask.ts'], ['web/ask.ts']],
  ],
];

describe('the code for more than one place', () => {
  it.each(PROJECTS)(
    'fits each of them: %s',
    (_, requirement, files, expected) => {
      const calls = expected.flat().sort();
      const { graph, project, steps: all, link, text } = reportOn(files, calls);
      expect(shared(all, requirement)).toEqual(expected);
      // The links go to the code for the place, and that is the code of its project.
      const headings = all.map((s) => s.heading);
      expect(new Set(headings.map(anchorOf)).size).toBe(headings.length);
      for (const step of all) {
        const places = placesOf(step);
        expect(link(places, step.requirement)).toBe(
          `[${step.heading}](#${anchorOf(step.heading)})`
        );
        const own = { requirement: step.requirement, ...project };
        for (const { code } of solutionFor({ place: places[0], ...own }).files)
          expect(text).toContain(code.trimEnd());
      }
      expect(all.flatMap((s) => s.missing)).toHaveLength(graph.gaps.length);
    }
  );

  it('is not that of a call which streams, when one does not', () => {
    const calls = ['a.ts', 'b.ts', 'c.ts'];
    const { steps: all } = reportOn({}, calls, [
      {},
      { callee: 'streamText' },
      { callee: 'generateText' },
    ]);
    expect(shared(all, 'CL-TYPE')).toEqual([['a.ts', 'c.ts'], ['b.ts']]);
    const title = 'Check the answer with a schema before using it';
    expect(
      all.filter((s) => s.requirement === 'CL-TYPE').map((s) => s.heading)
    ).toEqual([`${title} (version 1)`, `${title} (version 2)`]);
  });

  it('stays one text for 500 places in one project, in little time', () => {
    const calls = Array.from(
      { length: 500 },
      (_, i) => `src/main/java/shop/p${i}/Client${i}.java`
    );
    const files = Object.fromEntries(
      calls.map((f, i) => [f, java(`shop.p${i}`, `Client${i}`)])
    );
    const from = process.cpuUsage();
    const { steps: all, text } = reportOn({ 'pom.xml': POM, ...files }, calls);
    const { user, system } = process.cpuUsage(from);
    expect(all.map((s) => placesOf(s).length)).toEqual(all.map(() => 500));
    expect(text).toContain('package shop.p0;');
    expect((user + system) / 1000).toBeLessThan(20_000);
  });

  it('says how to get the code for another place whole', () => {
    // The default of 8000 bytes cuts off what a place with three checks needs.
    expect(report).toContain('show <touchpointId> --max-bytes 20000`');
    expect(report).toContain('have a version of their own');
  });
});
