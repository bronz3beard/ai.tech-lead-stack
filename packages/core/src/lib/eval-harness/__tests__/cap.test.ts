import { CapExceeded, capJson } from '../cap';

const bytes = (text: string) => Buffer.byteLength(text);
const value = {
  id: 'repo',
  gaps: Array.from({ length: 20 }, (_, i) => ({ n: i, text: 'gap ' + i })),
  notes: ['first', 'second', 'third'],
};

describe('capJson', () => {
  it('keeps a value that fits, with an empty truncated list', () => {
    const text = capJson({ value, maxBytes: 8000, dropOrder: ['gaps'] });
    expect(JSON.parse(text)).toEqual({ ...value, truncated: [] });
  });

  it('drops array tails in drop order until the text fits', () => {
    const text = capJson({
      value,
      maxBytes: 300,
      dropOrder: ['notes', 'gaps'],
    });
    expect(bytes(text)).toBeLessThanOrEqual(300);
    const out = JSON.parse(text);
    expect(out.notes).toEqual([]);
    expect(out.gaps).toEqual(value.gaps.slice(0, out.gaps.length));
    expect(out.truncated).toEqual([
      { field: 'notes', kept: 0, dropped: 3 },
      { field: 'gaps', kept: out.gaps.length, dropped: 20 - out.gaps.length },
    ]);
    const oneMore = { ...out, gaps: value.gaps.slice(0, out.gaps.length + 1) };
    expect(bytes(JSON.stringify(oneMore))).toBeGreaterThan(300);
  });

  it('throws CapExceeded when the fixed fields alone exceed the cap', () => {
    expect(() =>
      capJson({ value, maxBytes: 20, dropOrder: ['notes', 'gaps'] })
    ).toThrow(CapExceeded);
  });

  it('refuses a drop field that is not an array', () => {
    expect(() => capJson({ value, maxBytes: 300, dropOrder: ['id'] })).toThrow(
      'capJson: id is not an array'
    );
  });
});
