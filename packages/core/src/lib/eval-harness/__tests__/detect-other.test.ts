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
  it('finds a literal URL', () => {
    expect(detect("fetch('http://x/api/embeddings');")).toEqual([embedding(1)]);
  });

  it.each([
    ['another host', "fetch('https://api.github.com/x');"],
    ['a concatenation', "fetch(base + '/api/embeddings');"],
  ])('ignores %s', (_label, source) => {
    expect(detect(source)).toEqual([]);
  });
});
