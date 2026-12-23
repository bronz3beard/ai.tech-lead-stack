import { missingPublicFields } from '../required-fields';

const probe = {
  file: 'zz-probe.md',
  surface: 'public',
  audience: ['developer'],
  category: 'Planning',
};

describe('missingPublicFields', () => {
  it('passes a public skill that has every field', () => {
    expect(missingPublicFields(probe)).toEqual([]);
  });

  it('names the file and the field when audience is missing', () => {
    expect(missingPublicFields({ ...probe, audience: [] })).toEqual([
      'zz-probe.md: audience is required',
    ]);
  });

  it.each([null, '', '  '])('requires a category (%p)', (category) => {
    expect(missingPublicFields({ ...probe, category })).toEqual([
      'zz-probe.md: category is required',
    ]);
  });

  it('asks nothing of an internal skill', () => {
    expect(
      missingPublicFields({
        ...probe,
        surface: 'internal',
        audience: [],
        category: null,
      })
    ).toEqual([]);
  });
});
