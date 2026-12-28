import { parseSource } from '../ast';
import {
  detectParsedSignals,
  detectSignals,
  endpointIn,
} from '../detect-signals';

const ids = (file: string, text: string) =>
  detectSignals({ file, text }).signals.map((s) => `${s.id} ${s.line}`);

describe('endpointIn', () => {
  it.each([
    ['https://api.openai.com/v1/responses', 'openai', 'cloud'],
    ['https://api.anthropic.com/v1/messages', 'anthropic', 'cloud'],
    [
      'https://generativelanguage.googleapis.com/v1beta/models/g:generateContent',
      'google',
      'cloud',
    ],
    ['https://acme.openai.azure.com/openai', 'openai', 'cloud'],
    [
      'https://bedrock-runtime.{region}.amazonaws.com/model',
      'unknown',
      'cloud',
    ],
    ['127.0.0.1:11434', 'ollama', 'local'],
    ['https://api.openai.com', 'openai', 'cloud'],
    ['https://api.openai.com/', 'openai', 'cloud'],
    ['https://api.openai.com:443/v1/responses', 'openai', 'cloud'],
    ['https://api.openai.com/{version}/responses', 'openai', 'cloud'],
    ['https://api.openai.com/%s', 'openai', 'cloud'],
    ['https://api.openai.com/chat/completions', 'openai', 'cloud'],
    ['http://localhost:11434/api', 'ollama', 'local'],
    ['http://localhost:11434/api/chat\n', 'ollama', 'local'],
  ])('%s is %s/%s', (url, name, locality) => {
    expect(endpointIn(url)).toMatchObject({ name, locality });
  });

  it.each([
    'https://api.openai.com.evil.example/v1',
    'https://api.openai.com/v1/models',
    'https://api.openai.com/v1/models/{model}',
    'https://api.anthropic.com/v1/models/claude-opus-5-6',
    'http://localhost:11434/api/tags',
    'http://localhost:3000',
    'see https://api.openai.com',
    'https://api.openai.com/docs',
    'https://api.openai.com/docs/api-reference/chat/completions',
    'https://api.openai.com/api-keys',
    'https://api.anthropic.com/favicon.ico',
    'api.openai.com is not reachable',
    'https://api.openai.com https://api.anthropic.com',
    'OPENAI_API_KEY',
    'gpt-6.2-sol',
  ])('%s is no touchpoint', (text) => {
    expect(endpointIn(text)).toBeNull();
  });
});

describe('detectSignals', () => {
  it('finds an agent CLI in an argument list of any language', () => {
    expect(
      ids(
        'a.py',
        'subprocess.run(["claude", "-p", prompt])\nx = ["claude", "help"]\n# ["codex", "exec"]\n'
      )
    ).toEqual(['a.py#agent-cli:claude:1 1']);
    expect(ids('a.go', 'exec.Command("codex", "exec", p)')).toEqual([
      'a.go#agent-cli:codex:1 1',
    ]);
  });

  it('finds hosts and agent CLIs in shell, and no comment or message', () => {
    const text = `#!/bin/bash
curl https://api.openai.com/v1/responses -d "$body"
echo "\${#body} claude -p is not run here"
  ollama run gemma3 < prompt.txt
# claude -p "x"
command -v claude
`;
    expect(ids('a.sh', text)).toEqual([
      'a.sh#endpoint:1 2',
      'a.sh#agent-cli:ollama:1 4',
    ]);
  });
});

describe('a host that a file which is not parsed only names', () => {
  it.each([
    ['a.py', 'a list', 'BLOCKED = ["api.openai.com", "api.anthropic.com"]'],
    ['a.py', 'a list of origins', "X = ['self', 'https://api.openai.com/']"],
    ['a.py', 'a set', 'BLOCKED = {"api.openai.com", "example.com"}'],
    ['a.py', 'a tuple', 'BLOCKED = (\n  "api.openai.com",\n)'],
    ['a.py', 'the key of a table', 'NAMES = {"api.openai.com": "OpenAI"}'],
    ['a.py', 'a comparison', 'if url.host == "api.openai.com": stop()'],
    ['a.go', 'a list', 'var b = []string{"api.openai.com", "a.com"}'],
    [
      'a.go',
      'the key of a table',
      'm := map[string]bool{"api.openai.com": true}',
    ],
    ['a.go', 'a case', 'switch h {\ncase "api.openai.com":\n}'],
    ['a.rb', 'a list', "BLOCKED = ['api.openai.com'].freeze"],
    ['a.sh', 'a page', 'open https://api.openai.com/docs'],
  ])('%s: no touchpoint in %s', (file, _label, text) => {
    expect(ids(file, text)).toEqual([]);
  });

  it.each([
    ['a.py', 'a client', 'c = HTTPSConnection("api.openai.com")'],
    ['a.py', 'a client with a port', 'c = connect("api.openai.com", 443)'],
    ['a.py', 'a value', 'C = {"host": "api.openai.com", "port": 443}'],
    ['a.py', 'a choice', 'h = "api.openai.com" if a else b'],
    ['a.py', 'a default', 'def ask(host="api.openai.com"): pass'],
    ['a.py', 'an address in a list', 'U = ["https://api.openai.com/v1"]'],
    [
      'a.py',
      'a command',
      'run(["curl", "https://api.openai.com/v1/responses"])',
    ],
    [
      'a.py',
      'a list in a file with a path to call',
      'H = ["https://api.openai.com"]\npost(H[0] + "/v1/chat/completions")',
    ],
    ['a.go', 'a struct', 'c := Config{Host: "api.openai.com"}'],
    ['a.cs', 'a pair', 'x = new() { { "openai", "https://api.openai.com" } };'],
    ['a.cs', 'a choice', 'var h = a ? "api.openai.com" : b;'],
    ['a.sh', 'a call', 'curl https://api.openai.com/v1/responses'],
  ])('%s: a touchpoint in %s', (file, _label, text) => {
    expect(ids(file, text)).toEqual([expect.stringContaining('#endpoint:1')]);
  });

  it('is so for an agent in a list of suggestions', () => {
    const list = '[["ollama", "run"], ["ollama", "pull"], ["docker", "run"]]';
    expect(ids('a.py', `S = ${list}`)).toEqual([]);
    expect(ids('a.py', `for c in ${list}: subprocess.run(c)`)).toEqual([
      'a.py#agent-cli:ollama:1 1',
    ]);
    expect(ids('a.py', 'A = [["claude", "-p"], ["codex", "exec"]]')).toEqual([
      'a.py#agent-cli:claude:1 1',
      'a.py#agent-cli:codex:1 1',
    ]);
  });
});

describe('an agent whose name stands in a variable', () => {
  const unread = (file: string, text: string) =>
    detectSignals({ file, text }).unreadStarts;

  it.each([
    ['a.py', 'AGENT = "claude"\nsubprocess.run([AGENT, "-p", q])'],
    ['a.py', 'AGENT: str = "claude"\ncmd = [AGENT, "--model", m, "-p", q]'],
    ['a.py', 'def ask(q, bin="claude"):\n  return run([bin, "-p", q])'],
    ['a.go', 'const agent = "claude"\nexec.Command(agent, "-p", q)'],
    ['a.go', 'agent := "claude"\nexec.Command(agent, "-p", q)'],
    ['a.rb', "AGENT = 'claude'\nOpen3.capture2(AGENT, '-p', q)"],
    ['a.php', '$agent = "claude";\nnew Process([$agent, "-p", $q]);'],
    ['A.java', 'String agent = "claude";\nnew ProcessBuilder(agent, "-p", q);'],
  ])('is found in %s: %s', (file, text) => {
    expect(ids(file, text)).toEqual([`${file}#agent-cli:claude:1 2`]);
    expect(unread(file, text)).toEqual([]);
  });

  it.each([
    [
      'a.py',
      'AGENTS = ["claude", "codex"]\nfor a in AGENTS:\n  subprocess.run([a, "-p", q])',
      'a',
    ],
    [
      'a.py',
      'AGENTS = ["claude", "codex"]\nsubprocess.run([AGENTS[0], "-p", q])',
      'AGENTS[0]',
    ],
    [
      'a.go',
      'var bins = []string{"claude"}\nexec.Command(cfg.Bin, "-p", q)',
      'cfg.Bin',
    ],
  ])('is named when the code does not tell it: %s', (file, text, name) => {
    expect(ids(file, text)).toEqual([]);
    expect(unread(file, text)).toEqual([name]);
  });

  it.each([
    ['names that nothing runs', 'AGENTS = ["claude", "codex"]\nprint(AGENTS)'],
    [
      'another program',
      'AGENTS = ["claude"]\nPM = "npm"\nsubprocess.run([PM, "run", "build"])',
    ],
    ['no agent at all', 'subprocess.run([bin, "-p", path])'],
    ['an option of its own', 'p.add_argument("-p", choices=["claude"])'],
  ])('is not in a file with %s', (_label, text) => {
    expect(ids('a.py', text)).toEqual([]);
    expect(unread('a.py', text)).toEqual([]);
  });
});

describe('a long line without spaces (minified code)', () => {
  it('is read in linear time', () => {
    const { user } = process.cpuUsage();
    expect(ids('a.c', 'a('.repeat(200_000))).toEqual([]);
    // The time of this process, so that a busy machine does not count.
    expect(process.cpuUsage().user - user).toBeLessThan(5_000_000);
  });
});

describe('detectParsedSignals', () => {
  const lines = (text: string, known: boolean) =>
    detectParsedSignals({
      sf: parseSource({ path: 'a.tsx', text }),
      known,
    }).map((s) => s.line);
  const text = `const URL = 'http://localhost:11434/v1';
fetch('https://api.openai.com/v1/responses');
fetch(\`https://api.anthropic.com/v1/\${path}\`);
fetch('http://localhost:11434/api/embeddings');
// 'https://api.openai.com/v1/responses'
`;

  it('leaves embeddings to the full parse, and comments out', () => {
    expect(lines(text, false)).toEqual([1, 2, 3]);
  });

  it('reads a host or path built with ${…}', () => {
    const t = (s: string) => `fetch(\`${s}\`);`;
    expect(
      lines(
        [
          t('https://bedrock-runtime.${r}.amazonaws.com/model/x/invoke'),
          t(
            'https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent'
          ),
        ].join('\n'),
        false
      )
    ).toEqual([1, 2]);
  });

  it.each([
    ['a set', "new Set(['api.openai.com', 'api.anthropic.com']);"],
    ['a list of origins', "const C = [\"'self'\", 'https://api.openai.com'];"],
    ['the key of a table', "const N = { 'api.openai.com': 'OpenAI' };"],
    ['pairs', "new Map([['api.openai.com', 'OpenAI']]);"],
    ['a comparison', "if (u.host === 'api.openai.com') stop();"],
    ['a case', "switch (h) { case 'api.openai.com': stop(); }"],
    ['a question', "if (u.startsWith('https://api.openai.com')) stop();"],
    ['a type', "type Host = 'api.openai.com' | 'api.anthropic.com';"],
    ['a page', "const L = { docs: 'https://api.openai.com/docs' };"],
    [
      'an element of a page',
      'const F = <input placeholder="https://api.openai.com/v1" />;',
    ],
  ])('takes a host in %s for no call', (_label, source) => {
    expect(lines(source, false)).toEqual([]);
    expect(lines(source, true)).toEqual([]);
  });

  it.each([
    ['a const', "const H = 'api.openai.com';"],
    ['an option', "https.request({ hostname: 'api.openai.com', path });"],
    ['a default', "const U = process.env.U ?? 'https://api.openai.com';"],
    ['a client', "axios.create({ baseURL: 'https://api.openai.com' });"],
    ['a sum', "fetch('https://api.openai.com' + path);"],
    ['a choice', "const U = a ? 'https://api.openai.com' : b;"],
    ['a table', "const U = { openai: 'https://api.openai.com' };"],
    ['a list of addresses', "const U = ['https://api.openai.com/v1'];"],
    ['a pair', "const U = new Map([['openai', 'https://api.openai.com']]);"],
    [
      'a list that a call reads',
      "const H = ['https://api.openai.com']; fetch(`${H[0]}/v1/responses`);",
    ],
    [
      'the parts of an address',
      "fetch(['https://api.openai.com', 'v1', 'responses'].join('/'));",
    ],
    ['a component', 'const C = <Chat url="https://api.openai.com/v1" />;'],
  ])('keeps a host in %s', (_label, source) => {
    expect(lines(source, false)).toEqual([1]);
  });

  it('takes a host next to a known client as its setting, unless called', () => {
    expect(lines(text, true)).toEqual([2, 3]);
  });
});
