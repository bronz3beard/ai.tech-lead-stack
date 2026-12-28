import type ts from 'typescript';

import { agentCommandsOf, unreadCommandsOf } from '../agent-commands';
import { parseSource } from '../ast';
import { graphOf } from './fixtures/graph-of';

/** `src/a.ts` with `text`, beside other files of the project. */
function project(text: string, others: Record<string, string> = {}) {
  const files = { 'src/a.ts': text, ...others };
  const sources = new Map<string, ts.SourceFile>(
    Object.entries(files).map(([path, t]) => [
      path,
      parseSource({ path, text: t }),
    ])
  );
  return { sf: sources.get('src/a.ts')!, sources };
}
/** The agents that each command may start. */
const agents = (text: string, others?: Record<string, string>) => {
  const { sf, sources } = project(text, others);
  return agentCommandsOf(sf, sources).map((c) => c.cli);
};
const unread = (text: string, others?: Record<string, string>) => {
  const { sf, sources } = project(text, others);
  return unreadCommandsOf(sf, sources);
};

const LIST = "const AGENTS = ['claude', 'codex'] as const;\n";
const TABLE = "const BIN = { fast: 'codex', best: 'claude' };\n";
const ROWS =
  "const ROWS = [{ bin: 'claude', args: ['-p'] }, { bin: 'codex', args: ['exec'] }];\n";

describe('an agent whose name stands in a value', () => {
  it.each([
    ['a const', "const AGENT = 'claude'; spawn(AGENT, ['-p', q]);", 'claude'],
    ['a setting', "spawn(process.env.AGENT ?? 'claude', ['-p', q]);", 'claude'],
    [
      'a choice',
      "spawn(isWindows ? 'claude.cmd' : 'claude', ['-p', q]);",
      'claude',
    ],
    [
      'a variable that is set twice',
      "let bin = 'claude'; if (x) bin = 'codex'; spawn(bin, ['-p', q]);",
      'claude/codex',
    ],
    ['one of a list', `${LIST}execFileSync(AGENTS[0], ['-p', q]);`, 'claude'],
    [
      'any of a list',
      `${LIST}execFileSync(AGENTS[i]!, ['-p', q]);`,
      'claude/codex',
    ],
    [
      'the one that is found in a list',
      `${LIST}execFileSync(AGENTS.find(has)!, ['-p', q]);`,
      'claude/codex',
    ],
    [
      'each of a list',
      `${LIST}AGENTS.map((a) => execFileSync(a, ['-p', q]));`,
      'claude/codex',
    ],
    [
      'each of a list, by a function',
      `${LIST}const ask = (a: string) => execFileSync(a, ['-p', q]);\nAGENTS.filter(has).forEach(ask);`,
      'claude/codex',
    ],
    [
      'a loop over a list',
      `${LIST}for (const a of AGENTS) spawnSync(a, ['-p', q]);`,
      'claude/codex',
    ],
    ['a table', `${TABLE}spawn(BIN[kind], ['-p', q]);`, 'claude/codex'],
    ['a field of a table', `${TABLE}spawn(BIN.best, ['-p', q]);`, 'claude'],
    [
      'the values of a table',
      `${TABLE}Object.values(BIN).map((b) => spawn(b, ['-p', q]));`,
      'claude/codex',
    ],
    [
      'the keys of a table',
      "const COST = { claude: 3, codex: 2 };\nfor (const b of Object.keys(COST)) spawn(b, ['-p', q]);",
      'claude/codex',
    ],
    [
      'rows with their arguments',
      `${ROWS}ROWS.map((r) => spawn(r.bin, [...r.args, q]));`,
      'claude/codex',
    ],
    [
      'the parts of rows',
      `${ROWS}ROWS.map(({ bin, args }) => spawn(bin, [...args, q]));`,
      'claude/codex',
    ],
    [
      'the part of an object',
      "const { bin: cmd } = { bin: 'claude' }; spawn(cmd, ['-p', q]);",
      'claude',
    ],
    [
      'a parameter',
      "const ask = (bin: string, q: string) => spawn(bin, ['-p', q]);\nask('claude', 'hi');",
      'claude',
    ],
    [
      'the default of a parameter',
      "export function ask(q: string, bin = 'claude') { return spawn(bin, ['-p', q]); }",
      'claude',
    ],
    [
      'a field of a class',
      "class A { bin = 'claude'; ask(q: string) { return spawn(this.bin, ['-p', q]); } }",
      'claude',
    ],
    [
      'what a function gives back',
      "const pick = (x: boolean) => { if (x) return 'claude'; return 'codex'; };\nspawn(pick(y), ['-p', q]);",
      'claude/codex',
    ],
    ['an array', "const A = 'claude'; Bun.spawn([A, '-p', q]);", 'claude'],
    ['a template', "const A = 'claude'; await $`${A} -p ${q}`;", 'claude'],
  ])('is found: %s', (_label, text, found) => {
    expect(agents(text)).toEqual([found]);
    expect(unread(text)).toEqual([]);
  });

  it.each([
    ['a const', "const FLAGS = ['-p'];\nspawn('claude', [...FLAGS, q]);"],
    ['a flag', "const FLAG = '-p';\nspawn('claude', [FLAG, q]);"],
    [
      'a parameter',
      "const run = (args: string[]) => spawnSync('claude', args);\nrun(['-p', q]);",
    ],
    ['a list that is longer', "spawn('claude', ['-p'].concat(more));"],
  ])('is found with its arguments in %s', (_label, text) => {
    expect(agents(text)).toEqual(['claude']);
  });

  it.each([
    [
      "import { AGENT } from './config';\nspawn(AGENT, ['-p', q]);",
      "export const AGENT = 'claude';",
    ],
    [
      "import { AGENTS } from './config';\nfor (const a of AGENTS) spawn(a.bin, ['-p', q]);",
      "export const AGENTS = [{ bin: 'claude' }];",
    ],
    [
      "import * as config from './config';\nspawn(config.AGENT, ['-p', q]);",
      "export const AGENT = 'claude';",
    ],
  ])('is found in another file: %s', (text, config) => {
    expect(agents(text, { 'src/config.ts': config })).toEqual(['claude']);
  });

  it.each([
    [
      'its first word and the rest',
      "const C = ['ollama', 'run', 'llama3.2'];\nspawn(C[0], C.slice(1));",
      ['ollama'],
    ],
    [
      'the parts of a command',
      "const [bin, ...args] = ['claude', '-p'];\nspawn(bin, [...args, q]);",
      ['claude'],
    ],
    [
      'a list of commands',
      "const ALL = [['claude', '-p'], ['codex', 'exec']];\nfor (const [bin, ...args] of ALL) spawn(bin, [...args, q]);",
      ['claude', 'codex'],
    ],
    [
      'what a helper gets',
      "const run = (bin: string, args: string[]) => spawnSync(bin, args);\nrun('claude', ['-p', q]);",
      ['claude'],
    ],
    [
      'what a helper gets in a const',
      "const run = (bin: string, args: string[]) => spawnSync(bin, args);\nconst args = ['-p', q];\nrun('claude', args);",
      ['claude'],
    ],
    [
      'a table of commands',
      "const ALL = { a: ['claude', '-p'], b: ['codex', 'exec'] };\nconst [bin, ...args] = ALL[k];\nspawn(bin, [...args, q]);",
      ['claude', 'codex'],
    ],
  ])('is counted once: %s', (_label, text, found) => {
    expect(agents(text)).toEqual(found);
    expect(unread(text)).toEqual([]);
  });

  it.each([
    [
      'names that nothing runs',
      `${LIST}export const all = AGENTS.map((a) => a.toUpperCase());`,
    ],
    [
      'a version check',
      `${LIST}AGENTS.map((a) => spawnSync(a, ['--version']));`,
    ],
    [
      'a look for the program',
      `${LIST}AGENTS.map((a) => spawnSync('which', [a]));`,
    ],
    ['another program', `${LIST}const M = 'mkdir'; spawnSync(M, ['-p', dir]);`],
    [
      'another list',
      `${LIST}const PMS = ['npm', 'pnpm'];\nfor (const p of PMS) spawnSync(p, ['run', 'build']);`,
    ],
    [
      'a task that asks nothing',
      "spawnSync('claude', ['mcp', 'add', ...more]);",
    ],
    ['a start without arguments', "spawn('claude', { stdio: 'inherit' });"],
    ['a callback', "execFile('claude', (error) => done(error));"],
    ['a name that a log gets', "log('claude', message);"],
  ])('is no command, and no file to name: %s', (_label, text) => {
    expect(agents(text)).toEqual([]);
    expect(unread(text)).toEqual([]);
  });
});

describe('a start of a program that may be an agent', () => {
  it.each([
    [
      'a name from outside',
      `${LIST}export const ask = (bin: string, q: string) => spawn(bin, ['-p', q]);`,
      'spawn',
    ],
    [
      'a name in what is read from a file',
      `${LIST}const c = JSON.parse(text);\nexecFileSync(c.bin, ['exec', q]);`,
      'execFileSync',
    ],
    [
      'arguments from outside',
      "export const ask = (args: string[]) => spawn('claude', args);",
      'spawn',
    ],
    [
      'flags from outside',
      "export const ask = (flags: string[], q: string) => spawn('claude', [...flags, q]);",
      'spawn',
    ],
    [
      'an array',
      `${LIST}export const ask = (b: string) => Bun.spawn([b, '-p', q]);`,
      'spawn',
    ],
    [
      'a template',
      `${LIST}export const ask = (b: string) => $\`\${b} -p \${q}\`;`,
      '$',
    ],
  ])('is named: %s', (_label, text, by) => {
    expect(agents(text)).toEqual([]);
    expect(unread(text)).toEqual([by]);
  });

  it('is named when a file that it imports names an agent', () => {
    const text =
      "import { binOf } from './config';\nexport const ask = (k: string) => spawn(binOf(k), ['-p', q]);";
    const config =
      "const KNOWN = ['claude'];\nexport const binOf = (k: string) => load(KNOWN, k);";
    expect(unread(text, { 'src/config.ts': config })).toEqual(['spawn']);
    expect(unread(text, { 'src/config.ts': 'export {};' })).toEqual([]);
  });

  it('is not named when it is a helper of a command that was found', () => {
    const helper =
      "const KNOWN = ['claude'];\nexport const run = (bin: string, args: string[]) => spawnSync(bin, args);";
    const caller = "import { run } from './run';\nrun('claude', ['-p', q]);";
    const { sources } = project(caller, { 'src/run.ts': helper });
    const sf = sources.get('src/run.ts')!;
    expect(agentCommandsOf(sf, sources)).toEqual([]);
    expect(unreadCommandsOf(sf, sources)).toEqual([]);
  });

  it('is not named when no agent is, or when a command was found', () => {
    const start = "export const go = (b: string) => spawn(b, ['-p', dir]);";
    expect(unread(start)).toEqual([]);
    expect(unread(`${start}\nspawn('claude', ['-p', q]);`)).toEqual([]);
  });
});

describe('the report on commands with such a name', () => {
  it('gives a command that may start several agents all their providers', async () => {
    const { touchpoints, unreadAi } = await graphOf({
      'src/a.ts': `${LIST}export const ask = (i: number, q: string) => execFileSync(AGENTS[i], ['-p', q]);`,
    });
    expect(touchpoints).toMatchObject([
      {
        id: 'src/a.ts#agent-cli:claude/codex:1',
        provider: {
          name: 'unknown',
          locality: 'dynamic',
          candidates: [
            { name: 'anthropic', locality: 'cloud' },
            { name: 'openai', locality: 'cloud' },
          ],
        },
      },
    ]);
    expect(unreadAi).toEqual([]);
  });

  it('names a file whose command was not read', async () => {
    const { touchpoints, unreadAi, ...graph } = await graphOf({
      'src/a.ts': `${LIST}export const ask = (bin: string, q: string) => spawn(bin, ['-p', q]);`,
      'src/b.py':
        'AGENTS = ["claude"]\nfor a in AGENTS:\n  subprocess.run([a, "-p", q])\n',
    });
    expect(touchpoints).toEqual([]);
    expect(unreadAi).toEqual([
      { file: 'src/a.ts', names: ['spawn'] },
      { file: 'src/b.py', names: ['a'] },
    ]);
    expect(JSON.stringify(graph)).toContain(
      'src/a.ts: may start an agent (spawn), but its name or its arguments could not be read'
    );
  });
});
