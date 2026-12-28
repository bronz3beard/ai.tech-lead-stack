import { forms, said, samples } from './fixtures/flow-samples';

describe.each([
  ['samples', samples('flow-tools.txt')],
  ['forms', forms('forms-tools.txt')],
])('tools and a fixed shape: the %s', (_, all) => {
  it.each(all)('$file $want $title', (sample) => {
    expect(said(sample)).toBe(sample.want);
    const text = sample.text.replaceAll('\n', '\r\n');
    expect(said({ ...sample, text })).toBe(sample.want);
  });
});
