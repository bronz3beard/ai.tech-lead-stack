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
