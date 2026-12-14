import { parseSource } from '../ast';
import { classifyProvider } from '../classify-provider';
import { detectSdkCalls } from '../detect-sdk-calls';

const candidates = [{ name: 'anthropic' as const, locality: 'cloud' as const }];

/** Provider name and locality of the file's first SDK call. */
const classify = (...lines: string[]) => {
  const sf = parseSource({
    path: 'src/a.ts',
    text: ["import { generateText } from 'ai';", ...lines].join('\n'),
  });
  const [{ call }] = detectSdkCalls(sf);
  const p = classifyProvider({ sf, call, candidates });
  return [p.name, p.locality, p.candidates ?? null];
};

describe('classifyProvider', () => {
  it.each([
    [
      'an imported model',
      ["import { model } from './models';"],
      'model',
      ['unknown', 'dynamic', candidates],
    ],
    [
      'a call to a non-factory',
      ["import { resolveModel } from './models';"],
      'resolveModel(id)',
      ['unknown', 'dynamic', candidates],
    ],
  ])('%s', (_label, header, model, expected) => {
    expect(classify(...header, `generateText({ model: ${model} });`)).toEqual(
      expected
    );
  });
});
