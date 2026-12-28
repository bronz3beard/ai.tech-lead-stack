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
      sf: parseSource({ path: 'a.ts', text }),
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

  it('takes a host next to a known client as its setting, unless called', () => {
    expect(lines(text, true)).toEqual([2, 3]);
  });
});
