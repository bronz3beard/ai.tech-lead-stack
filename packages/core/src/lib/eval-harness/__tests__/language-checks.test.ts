import { CALLS } from './fixtures/language-calls';
import { type Files, graphOf } from './fixtures/graph-of';

/** What the report says about one check of the call in `file`. */
async function stateOf(files: Files, file: string, requirement: string) {
  const g = await graphOf(files);
  const t = g.touchpoints.find((x) => x.file === file);
  if (!t) throw new Error(`no touchpoint in ${file}`);
  if (
    g.gaps.some((x) => x.touchpointId === t.id && x.requirement === requirement)
  )
    return 'gap';
  if (t.present.includes(requirement)) return 'present';
  return t.unknown.includes(`control:${requirement}`)
    ? 'unknown'
    : 'not listed';
}

describe.each(CALLS)('%s', (_name, file, code) => {
  const repo = { [file]: code };
  it('has no eval', async () => {
    expect(await stateOf(repo, file, 'CL-EVAL')).toBe('unknown');
  });
  it('has no measured judge', async () => {
    expect(await stateOf(repo, file, 'CL-JUDGE')).toBe('unknown');
  });
  it('has no test on pull requests', async () => {
    expect(await stateOf(repo, file, 'CL-GATE')).toBe(
      file.endsWith('.py') ? 'gap' : 'not listed'
    );
  });
});
