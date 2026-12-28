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
  ])('ignores %s', (_label, source) => {
    expect(detect(source)).toEqual([]);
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
  ])('ignores %s', (_label, source) => {
    expect(detect(source)).toEqual([]);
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
