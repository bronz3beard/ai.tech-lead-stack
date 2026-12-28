import { parseSource } from '../ast';
import { detectOther } from '../detect-other';

const linesOf = (text: string) =>
  detectOther(parseSource({ path: 'src/a.ts', text })).map((t) => t.line);
const URL = "'http://localhost:11434/api/embeddings'";

describe('an address that is what a setting falls back to', () => {
  it.each([
    ['in the call', `fetch(process.env.X ?? ${URL});`],
    ['in a const', `const U = process.env.X ?? ${URL}; fetch(U);`],
    ['after two settings', `fetch(process.env.X ?? process.env.Y ?? ${URL});`],
    ['after two, or empty', `fetch(process.env.X || process.env.Y || ${URL});`],
  ])('is found %s', (_label, text) => {
    expect(linesOf(text)).toEqual([1]);
  });

  it.each([
    ["the app's own server", "fetch(process.env.X ?? '/api/embeddings');"],
    ['another address', "fetch(process.env.X ?? 'http://x/api/users');"],
    ['an address that is not the default', `fetch(process.env.X && ${URL});`],
  ])('is no place for %s', (_label, text) => {
    expect(linesOf(text)).toEqual([]);
  });
});
