import { parseSource } from '../ast';
import { detectOther } from '../detect-other';

const detect = (...lines: string[]) =>
  detectOther(parseSource({ path: 'src/a.ts', text: lines.join('\n') })).map(
    ({ id, line, class: cls, provider }) => [
      id,
      line,
      cls,
      `${provider.name}/${provider.locality}`,
    ]
  );

const embedding = (line: number) => [
  'src/a.ts#fetch:1',
  line,
  'embedding',
  'ollama/local',
];

describe('detectOther: embeddings fetch', () => {
  it('finds the const inside the function (codebase.ts:59-63 shape)', () => {
    expect(
      detect(
        'async function search() {',
        '  const OLLAMA_URL =',
        "    process.env.OLLAMA_URL || 'http://localhost:11434/api/embeddings';",
        '  const response = await fetch(OLLAMA_URL, { method: "POST" });',
        '}'
      )
    ).toEqual([embedding(4)]);
  });

  it('finds the const at module level (build-index.ts:19 shape)', () => {
    expect(
      detect(
        "const OLLAMA_URL = process.env.OLLAMA_URL || 'http://localhost:11434/api/embeddings';",
        'async function embed(text) {',
        '  return fetch(OLLAMA_URL, {});',
        '}'
      )
    ).toEqual([embedding(3)]);
  });

  it('finds a literal URL', () => {
    expect(detect("fetch('http://x/api/embeddings');")).toEqual([embedding(1)]);
  });

  it.each([
    ['another host', "fetch('https://api.github.com/x');"],
    ['a parameter', 'function f(url) { return fetch(url); }'],
    ['a let', "let u = 'http://x/api/embeddings'; fetch(u);"],
    ['a concatenation', "fetch(base + '/api/embeddings');"],
    ["the app's own server", "fetch('/api/embeddings', { method: 'POST' });"],
    ['its own server in a const', "const U = '/api/embeddings'; fetch(U);"],
    [
      'its own server behind a setting',
      "fetch(process.env.U || './api/embeddings');",
    ],
  ])('ignores %s', (_label, source) => {
    expect(detect(source)).toEqual([]);
  });
});

describe('detectOther: the arguments of an agent command', () => {
  const evidence = (args: string) => {
    const text = `const args = [${args}];`;
    const [found] = detectOther(parseSource({ path: 'src/a.ts', text }));
    return found.provider.evidence;
  };
  const cut = 'x'.repeat(100);

  it.each([
    [
      'one argument',
      "'claude', '-p', '--api-key=zzMADEUPzz0007'",
      '[claude -p --api-key=…]',
    ],
    [
      'two arguments',
      "'claude', '-p', '--api-key', 'zzMADEUPzz0007'",
      '[claude -p --api-key …]',
    ],
    [
      'a value that looks harmless',
      "'claude', '--token', 'abc', '-p'",
      '[claude --token … -p]',
    ],
    [
      'a value that holds a sign',
      "'claude', '--api-key', 'a1&zz(2024)!zz', '--token', 'one;zz two', '-p'",
      '[claude --api-key … --token … -p]',
    ],
    [
      'such a value behind the flag itself',
      "'claude', '-p', '--password=zz,horse9(zz', '--verbose'",
      '[claude -p --password=… --verbose]',
    ],
    [
      'a header',
      "'claude', '-p', '-H', 'Authorization: Bearer zzMADEUPzz0007'",
      '[claude -p -H Authorization: Bearer …]',
    ],
    [
      'a prompt',
      "'claude', '-p', 'Log in.\\nUse password=zzMADEUPzz0007'",
      '[claude -p Log in.\nUse password=…]',
    ],
    [
      'a place that the cut would split',
      `'claude', '-p', '${cut}', '--token', 'zzMADEUPzz0007'`,
      `[claude -p ${cut}`,
    ],
  ])('are copied without a secret in %s', (_label, args, shown) => {
    expect(evidence(args)).toContain(shown);
    expect(evidence(args)).not.toMatch(/zz|abc/);
  });

  it('are copied up to a limit, with a mark for what is not a string', () => {
    expect(evidence("'ollama', 'run', 'llama3'")).toBe('[ollama run llama3]');
    expect(evidence("'claude', '-p', '--token', token, 'Go on'")).toBe(
      '[claude -p --token … Go on]'
    );
    expect(evidence("'claude', '-p', '--max-tokens', '4000', 'Go on'")).toBe(
      '[claude -p --max-tokens 4000 Go on]'
    );
    const long = evidence(`'claude', '-p', '${'x'.repeat(5000)}'`);
    expect(long.length).toBeLessThan(200);
  });
});

describe('detectOther: agent CLIs and the MCP tool surface', () => {
  it('finds prompt-running CLI arrays, also across lines', () => {
    expect(
      detect(
        "const a = ['agy', '--model', m, '-p'];",
        'const c = [',
        "  'codex',",
        "  'exec',",
        '  prompt,',
        '];',
        "run('x', ['claude', '--print']); spawn('ollama', ['ollama', 'run', 'gemma4:31b']);"
      )
    ).toEqual([
      ['src/a.ts#agent-cli:agy:1', 1, 'agent-cli', 'google/cloud'],
      ['src/a.ts#agent-cli:codex:1', 2, 'agent-cli', 'openai/cloud'],
      ['src/a.ts#agent-cli:claude:1', 7, 'agent-cli', 'anthropic/cloud'],
      ['src/a.ts#agent-cli:ollama:1', 7, 'agent-cli', 'ollama/local'],
    ]);
  });

  it('finds a command that a call gets as a name and its arguments', () => {
    expect(
      detect(
        "spawnSync('claude', ['-p', q], { cwd });",
        "const args = ['exec', ...more, q];",
        "const out = await execFileAsync('codex', args);",
        "await execa('gemini', ['--model', m, '-p', q]);",
        "cp.spawn('ollama', ['run', 'gemma4:31b']);"
      )
    ).toEqual([
      ['src/a.ts#agent-cli:claude:1', 1, 'agent-cli', 'anthropic/cloud'],
      ['src/a.ts#agent-cli:codex:1', 3, 'agent-cli', 'openai/cloud'],
      ['src/a.ts#agent-cli:gemini:1', 4, 'agent-cli', 'google/cloud'],
      ['src/a.ts#agent-cli:ollama:1', 5, 'agent-cli', 'ollama/local'],
    ]);
  });

  it('finds a command written after `$`', () => {
    expect(
      detect(
        'await $`claude -p ${q}`;',
        'await $({ cwd })`codex exec --json ${q}`;',
        'await $`ollama run gemma4:31b`;'
      )
    ).toEqual([
      ['src/a.ts#agent-cli:claude:1', 1, 'agent-cli', 'anthropic/cloud'],
      ['src/a.ts#agent-cli:codex:1', 2, 'agent-cli', 'openai/cloud'],
      ['src/a.ts#agent-cli:ollama:1', 3, 'agent-cli', 'ollama/local'],
    ]);
  });

  it.each([
    ['a command in a variable', "spawn(bin, ['-p', q]);"],
    ['arguments in a parameter', "const f = (a) => spawn('claude', a);"],
    ['a name without arguments', "ask('claude', q);"],
    ['a version check after `$`', '$`claude --version`;'],
    ['another template', 'css`claude -p ${q}`;'],
    ['a word every object has', "const x = ['constructor', 'run'];"],
    ['a version check', "run('claude', ['--version']);"],
    ['a config call', "run('claude', ['mcp', 'add', name]);"],
    ['an unknown CLI', "const x = ['aider', 'run'];"],
    [
      'a list of suggestions',
      "const S = [['ollama', 'run'], ['ollama', 'pull'], ['docker', 'run']];",
    ],
  ])('ignores %s', (_label, source) => {
    expect(detect(source)).toEqual([]);
  });

  it.each([
    ['only agents', "const A = [['claude', '-p'], ['codex', 'exec']];", 2],
    ['a prompt', "const A = [['npm', 'test'], ['claude', '-p', 'go']];", 1],
    ['a pipe', "pipeline([['git', 'diff'], ['claude', '-p']]);", 1],
    [
      'a loop that starts each',
      "const A = [['npm', 'ci'], ['claude', '-p']]; for (const [c, ...a] of A) spawnSync(c, a);",
      1,
    ],
    ['one command by itself', "const A = ['claude', '-p'];", 1],
  ])('finds the commands of a list with %s', (_label, source, count) => {
    expect(detect(source)).toHaveLength(count);
  });

  it('finds the tool request handler as one touchpoint', () => {
    expect(
      detect(
        'server.setRequestHandler(ListToolsRequestSchema, list);',
        'server.setRequestHandler(CallToolRequestSchema, async (req) => {});'
      )
    ).toEqual([
      ['src/a.ts#mcp-tools:1', 2, 'mcp-tool-surface', 'mcp-client/dynamic'],
    ]);
  });
});
