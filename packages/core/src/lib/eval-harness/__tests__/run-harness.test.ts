import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { renderReport } from '../report';
import { readLatestGraph, runHarness, writeOutput } from '../run-harness';
import { graphOf } from './fixtures/graph-of';
import { ladderV1 } from './fixtures/inputs';

let root: string;
const put = async (file: string, text: string) => {
  await mkdir(path.dirname(path.join(root, file)), { recursive: true });
  await writeFile(path.join(root, file), text);
};

beforeAll(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'eh-run-'));
  await put('src/chat.ts', CALL);
  await put('src/chat.test.ts', "import { go } from './chat';\nit('x', go);\n");
  await put('package.json', JSON.stringify({ scripts: { test: 'jest' } }));
});
afterAll(() => rm(root, { recursive: true, force: true }));

const now = new Date('2026-12-14T09:30:00Z');
const CALL =
  "import { generateText } from 'ai';\nexport const go = (model) => generateText({ model });\n";

describe('runHarness', () => {
  it('builds the graph of a repo: touchpoints, controls, source statuses', async () => {
    const graph = await runHarness({
      root,
      mode: 'script-only',
      ladder: ladderV1,
      now,
    });
    expect(graph.generatedAt).toBe('2026-12-14T09:30:00.000Z');
    expect(graph.touchpoints.map((t) => [t.id, t.present])).toEqual([
      ['src/chat.ts#generateText:1', ['CL-TEST']],
    ]);
    expect(graph.sources.map((s) => `${s.id} ${s.status}`)).toEqual([
      'security-audit not-run',
      'technical-debt-auditor not-run',
      'clean-code not-run',
      'product-strategist not-run',
      'ai-impact-baseline not-run',
      'retro-ledger not-enabled',
    ]);
  });

  it('names what a path cannot name, and keeps going', async () => {
    const graph = await graphOf({
      '~/lib/a.ts': CALL,
      '~/package.json': '{}',
      'x:/b.py': 'import openai\n',
      '~$notes.md': '',
      'src/c\\d.ts': CALL,
      'src/~e/f.ts': CALL,
    });
    expect(graph.touchpoints.map((t) => t.file)).toEqual(['src/~e/f.ts']);
    expect(graph.couldNotSee.filter((l) => l.includes('a path'))).toEqual(
      ['src/c\\d.ts', 'x:/', '~$notes.md', '~/'].map(
        (place) =>
          `${place}: not read (a path may not start with ~ or a drive, or hold a backslash)`
      )
    );
  });

  it('names an unreadable test file in couldNotSee and keeps going', async () => {
    const test = path.join(root, 'src/locked.test.ts');
    await writeFile(test, 'export {};\n');
    await chmod(test, 0o000);
    try {
      const graph = await runHarness({
        root,
        mode: 'script-only',
        ladder: ladderV1,
        now,
      });
      expect(graph.couldNotSee).toContain(
        'src/locked.test.ts: not read (EACCES)'
      );
      expect(graph.touchpoints).toHaveLength(1);
    } finally {
      await rm(test, { force: true });
    }
  });

  it('names a file that is nested too deep and keeps going', async () => {
    const deep: Record<string, string> = {
      // The parser itself gives up on the first, a walk over the tree on the rest.
      'src/deep-list.ts': `export const a = ${'['.repeat(9000)}${']'.repeat(9000)};\n`,
      'src/deep-sum.ts': `export const b = 1${' + 1'.repeat(9000)};\n`,
      'src/deep-sum.test.ts': `it('adds', () => 1${' + 1'.repeat(9000)});\n`,
    };
    for (const [file, text] of Object.entries(deep)) await put(file, text);
    try {
      const graph = await runHarness({
        root,
        mode: 'script-only',
        ladder: ladderV1,
        now,
      });
      expect(
        graph.couldNotSee.filter((s) => s.includes('deep')).sort()
      ).toEqual(
        Object.keys(deep)
          .map((file) => `${file}: not read (nested too deep)`)
          .sort()
      );
      expect(graph.touchpoints.map((t) => [t.id, t.present])).toEqual([
        ['src/chat.ts#generateText:1', ['CL-TEST']],
      ]);
    } finally {
      for (const file of Object.keys(deep))
        await rm(path.join(root, file), { force: true });
    }
  });

  it('refuses a ladder missing a required-controls rung', async () => {
    const ladder = {
      ...ladderV1,
      rungs: ladderV1.rungs.filter((r) => r.id !== 'CL-EVAL'),
    };
    await expect(
      runHarness({ root, mode: 'script-only', ladder, now })
    ).rejects.toThrow(
      'required-controls names rungs missing from the ladder: CL-EVAL'
    );
  });
});

describe('a repo in several languages', () => {
  let mixed: string;
  const run = () =>
    runHarness({ root: mixed, mode: 'script-only', ladder: ladderV1, now });
  beforeAll(async () => {
    mixed = await mkdtemp(path.join(os.tmpdir(), 'eh-mixed-'));
    const files: Record<string, string> = {
      'web/chat.ts':
        "import { generateText } from 'ai';\nexport const go = (model) => generateText({ model });\n",
      'web/raw.ts':
        "export const ask = () => fetch('http://localhost:11434/api/chat');\n",
      'svc/app.py':
        'import ollama\nfrom openai import OpenAI\nOpenAI().responses.create(input="hi")\nollama.chat(model="gemma3:4b")\n',
      'svc/auth/login.py': 'import ollama\nollama.chat(model="m")\n',
      'web/direct.ts': "import OpenAI from 'openai';\n",
      'web/test/setup.ts':
        "http.post('https://api.openai.com/v1/responses');\n",
      'web/types.ts': "import type OpenAI from 'openai';\n",
      'web/required.js': "const { OpenAI } = require('openai');\n",
      'svc/chain.py': 'from langchain_openai import ChatOpenAI\n',
      'svc/test_app.py': 'import ollama\nollama.chat(model="m")\n',
      'tools/ask.lua': 'post("https://api.anthropic.com/v1/messages")\n',
      '.ai/hooks/auth.json': JSON.stringify({
        id: 'auth',
        action: 'block',
        condition: { diffContains: ['svc/auth/**'] },
      }),
    };
    for (const [file, text] of Object.entries(files)) {
      await mkdir(path.dirname(path.join(mixed, file)), { recursive: true });
      await writeFile(path.join(mixed, file), text);
    }
  });
  afterAll(() => rm(mixed, { recursive: true, force: true }));

  it('yields one graph, with unseen controls unknown and seen ones kept', async () => {
    const graph = await run();
    const own = (t: (typeof graph.touchpoints)[number]) =>
      t.score.unknownInputs.filter((u) => !u.startsWith('exposure:')).join(' ');
    expect(
      graph.touchpoints.map((t) => [t.id, t.present.join(), own(t)])
    ).toEqual([
      ['svc/app.py#responses.create:1', '', ''],
      ['svc/app.py#chat:1', '', 'control:CL-TYPE lr7:retry'],
      ['svc/auth/login.py#chat:1', 'CL-GATE', 'control:CL-TYPE lr7:retry'],
      // What it can damage is not seen, so it needs the checks of a call that
      // can do damage.
      ['tools/ask.lua#endpoint:1', '', 'control:CL-TYPE control:CL-GATE blast'],
      ['web/chat.ts#generateText:1', '', ''],
      [
        'web/raw.ts#endpoint:1',
        '',
        'control:CL-TYPE lr7:context-budget lr7:retry lr7:schema-tools',
      ],
    ]);
    const gaps = graph.gaps.map((g) => `${g.touchpointId} ${g.requirement}`);
    // The repository has no eval and no measured judge, so both are known, and
    // so is that nothing limits what the local model of the Python code gets.
    expect(gaps.filter((g) => /\.(py|lua)#/.test(g)).sort()).toEqual(
      graph.touchpoints
        .filter((t) => /\.(py|lua)$/.test(t.file))
        .flatMap((t) => [`${t.id} CL-EVAL`, `${t.id} CL-JUDGE`])
        .concat(
          ['svc/app.py', 'svc/auth/login.py'].map(
            (file) => `${file}#chat:1 LR7-context-budget`
          )
        )
        .sort()
    );
    expect(gaps).toContain('web/raw.ts#endpoint:1 CL-GATE');
    expect(gaps).not.toContain('web/raw.ts#endpoint:1 CL-TYPE');
    expect(graph.couldNotSee).toContain(
      'svc/chain.py: imports langchain, but no known call form was found'
    );
  });

  it('names a file whose SDK the full parse does not know', async () => {
    expect((await run()).couldNotSee).toContain(
      'web/direct.ts: imports openai, but no known call form was found'
    );
    expect((await run()).couldNotSee).toContain(
      'web/required.js: imports openai, but no known call form was found'
    );
    expect((await run()).couldNotSee.join()).not.toContain('web/types.ts');
  });

  it('never prints an unseen control as missing, whatever the priority', async () => {
    const own = await mkdtemp(path.join(os.tmpdir(), 'eh-prompt-'));
    const put = async (file: string, text: string) => {
      await mkdir(path.dirname(path.join(own, file)), { recursive: true });
      await writeFile(path.join(own, file), text);
    };
    await put(
      '.claude/agents/triage.md',
      '---\nname: triage\ndescription: d\n---\nSort it.\n'
    );
    await put('web/package.json', '{"scripts":{"build":"vite build"}}');
    await put('web/url.ts', "export const U = 'http://localhost:11434/v1';\n");
    const kinds = new Map([
      ['CL-EVAL', 'computational-sensor'],
      ['CL-TYPE', 'computational-guide'],
    ] as const);
    const rows = async () => {
      const graph = await runHarness({
        root: own,
        mode: 'script-only',
        ladder: ladderV1,
        now,
      });
      const lines = renderReport({ graph, kinds }).split('\n');
      const row = (start: string) =>
        lines.find((l) => l.startsWith(`| \`${start}`));
      return [row('.claude/agents/triage.md'), row('web/url.ts')];
    };
    const [prompt, url] = await rows();
    expect(prompt).toContain('| shape check ✗ | eval with known cases ✗ |');
    expect(url).toContain('shape check ?');
    // A test in another language may read the prompt; the script cannot tell.
    await put('test_triage.py', 'open(".claude/agents/triage.md")\n');
    expect((await rows())[0]).toContain(
      '| shape check ? | eval with known cases ? |'
    );
    await rm(own, { recursive: true, force: true });
  });

  it('marks unknown controls ? in the report, and two runs are identical', async () => {
    const outputs = async () => {
      const graph = await run();
      const kinds = new Map([
        ['CL-EVAL', 'computational-sensor'],
        ['CL-TYPE', 'computational-guide'],
      ] as const);
      return [JSON.stringify(graph, null, 2), renderReport({ graph, kinds })];
    };
    const [graph, report] = await outputs();
    expect(await outputs()).toEqual([graph, report]);
    const line = report
      .split('\n')
      .find((l) => l.startsWith('| `svc/app.py#chat:1` |'));
    expect(line).toContain('| shape check ? | eval with known cases ✗ |');
    expect(line).toContain('second try after a bad answer ?');
    // Any of these may be missing, which would raise the priority.
    expect(line).toMatch(/≥ 0\.5 \|$/);
    expect(report).toMatch(
      /\| `tools\/ask\.lua#endpoint:1` .*≥ 0\.5 \(unknown: the damage a wrong answer can do\)/
    );
  });
});

describe('writeOutput', () => {
  it('writes a file under the dated output folder, leaving no temp file', async () => {
    const graph = await runHarness({
      root,
      mode: 'script-only',
      ladder: ladderV1,
      now,
    });
    const file = await writeOutput({
      root,
      now,
      name: 'graph.json',
      text: JSON.stringify(graph),
    });
    expect(path.relative(root, file)).toBe(
      '.tls/output/eval-harness/2026-12-14/graph.json'
    );
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual(graph);
    expect(await readdir(path.dirname(file))).toEqual(['graph.json']);
    // Git ignores the folder through its own ignore file, not the project's.
    expect(await readFile(path.join(root, '.tls/.gitignore'), 'utf8')).toBe(
      '*\n'
    );
  });

  it('keeps an ignore file that is already there', async () => {
    const own = await mkdtemp(path.join(os.tmpdir(), 'eh-own-'));
    await mkdir(path.join(own, '.tls'));
    await writeFile(path.join(own, '.tls/.gitignore'), '*\n!keep.md\n');
    await writeOutput({ root: own, now, name: 'report.md', text: '# r\n' });
    expect(await readFile(path.join(own, '.tls/.gitignore'), 'utf8')).toBe(
      '*\n!keep.md\n'
    );
    await rm(own, { recursive: true, force: true });
  });

  it('refuses a folder under .tls that is a link, and writes nothing there', async () => {
    const own = await mkdtemp(path.join(os.tmpdir(), 'eh-link-'));
    const project = path.join(own, 'project');
    const victim = path.join(own, 'elsewhere/eval-harness/2026-12-14');
    await mkdir(path.join(project, '.tls'), { recursive: true });
    await mkdir(victim, { recursive: true });
    await writeFile(path.join(victim, 'report.md'), 'keep me');
    await symlink(
      path.join(own, 'elsewhere'),
      path.join(project, '.tls/output')
    );

    await expect(
      writeOutput({ root: project, now, name: 'report.md', text: '# r\n' })
    ).rejects.toThrow(
      `${path.join(project, '.tls/output')} is a link or a file, not a folder: remove or rename it, then try again`
    );
    expect(await readFile(path.join(victim, 'report.md'), 'utf8')).toBe(
      'keep me'
    );
    await rm(own, { recursive: true, force: true });
  });
});

describe('readLatestGraph', () => {
  it('reads the newest dated graph.json, schema-checked', async () => {
    const graph = await runHarness({
      root,
      mode: 'script-only',
      ladder: ladderV1,
      now,
    });
    const write = (date: string, generatedAt: string) =>
      put(
        `.tls/output/eval-harness/${date}/graph.json`,
        JSON.stringify({ ...graph, generatedAt })
      );
    await write('2026-12-13', '2026-12-13T00:00:00.000Z');
    await write('2026-12-15', '2026-12-15T00:00:00.000Z');
    await mkdir(path.join(root, '.tls/output/eval-harness/notes'));
    expect((await readLatestGraph(root)).generatedAt).toBe(
      '2026-12-15T00:00:00.000Z'
    );
  });

  it('skips a newer dated folder that has no graph.json', async () => {
    await put('.tls/output/eval-harness/2026-12-16/report.md', '# partial\n');
    expect((await readLatestGraph(root)).generatedAt).toBe(
      '2026-12-15T00:00:00.000Z'
    );
  });

  // A cloned repository decides what is in `.tls`: nothing is read through a
  // link, and no error quotes a file's text.
  it('refuses a graph.json that is a link, and one that is not JSON says so without its text', async () => {
    const own = await mkdtemp(path.join(os.tmpdir(), 'eh-graph-'));
    const dir = path.join(own, 'p', '.tls/output/eval-harness/2026-12-15');
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(own, 'secret.txt'), 'SECRET-TEXT');
    await symlink(path.join(own, 'secret.txt'), path.join(dir, 'graph.json'));
    await expect(readLatestGraph(path.join(own, 'p'))).rejects.toThrow(
      `${path.join(dir, 'graph.json')} is not a plain file`
    );
    await rm(path.join(dir, 'graph.json'));
    await writeFile(path.join(dir, 'graph.json'), 'SECRET-TEXT');
    const error = await readLatestGraph(path.join(own, 'p')).catch(
      (e: Error) => e
    );
    expect((error as Error).message).toBe(
      `${path.join(dir, 'graph.json')}: not JSON`
    );
    await rm(own, { recursive: true, force: true });
  });

  it('lists nothing through a linked output folder', async () => {
    const own = await mkdtemp(path.join(os.tmpdir(), 'eh-graph-'));
    await mkdir(path.join(own, 'p', '.tls/output'), { recursive: true });
    await mkdir(path.join(own, 'v', '2026-12-15'), { recursive: true });
    await symlink(
      path.join(own, 'v'),
      path.join(own, 'p', '.tls/output/eval-harness')
    );
    await expect(readLatestGraph(path.join(own, 'p'))).rejects.toThrow(
      'is a link or a file, not a folder'
    );
    await rm(own, { recursive: true, force: true });
  });

  it('asks for a new run when another version wrote the graph', async () => {
    const own = await mkdtemp(path.join(os.tmpdir(), 'eh-graph-'));
    const dir = path.join(own, '.tls/output/eval-harness/2026-12-15');
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, 'graph.json'), '{"schemaVersion":2}');
    await expect(readLatestGraph(own)).rejects.toThrow(
      /^\S+graph\.json was written by another version of eval-harness; run `eval-harness run` again$/
    );
    await rm(own, { recursive: true, force: true });
  });

  it('says to run first when there is no graph', async () => {
    await expect(readLatestGraph(path.join(root, 'src'))).rejects.toThrow(
      'no graph.json under .tls/output/eval-harness; run `eval-harness run` first'
    );
  });
});
