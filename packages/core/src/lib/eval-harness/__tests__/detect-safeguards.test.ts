import { parseSource } from '../ast';
import { detectSdkCalls } from '../detect-sdk-calls';
import { detectSafeguards } from '../detect-safeguards';

/** Safeguards of the file's first `generateText` call. */
const safeguards = (...lines: string[]) => {
  const sf = parseSource({
    path: 'src/a.ts',
    text: ["import { generateText } from 'ai';", ...lines].join('\n'),
  });
  return detectSafeguards({ sf, call: detectSdkCalls(sf)[0].call });
};

describe('detectSafeguards: retry by repair key or wrapper', () => {
  it('finds none on a plain call', () => {
    expect(safeguards('await generateText({ prompt });')).toEqual({
      hasRetry: false,
      hasContextBudget: false,
      safeguardEvidence: [],
    });
  });

  it.each([
    [
      'experimental_repairText',
      'generateText({ experimental_repairText: fix });',
      2,
    ],
    [
      'experimental_repairToolCall',
      'generateText({ experimental_repairToolCall });',
      2,
    ],
    ['pRetry', 'await pRetry(', '  () => generateText({}),', ');', 2],
    [
      'withRetry',
      'await client.withRetry(async () => {',
      '  return generateText({});',
      '});',
      2,
    ],
  ])('finds retry by %s', (form, ...rest) => {
    const line = rest.at(-1) as number;
    expect(safeguards(...(rest.slice(0, -1) as string[]))).toMatchObject({
      hasRetry: true,
      safeguardEvidence: [{ safeguard: 'retry', form, line }],
    });
  });

  it('ignores a call merely next to a retry wrapper', () => {
    expect(
      safeguards('await pRetry(() => other());', 'await generateText({});')
        .hasRetry
    ).toBe(false);
  });
});
