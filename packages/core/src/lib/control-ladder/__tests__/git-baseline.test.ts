import { readFileSync } from 'node:fs';
import path from 'node:path';

import { LADDER_REPO_PATH } from '../control-ladder-schema';
import {
  BaselineRefError,
  gitUserName,
  readBaseline,
  type RunGit,
} from '../git-baseline';

const ladderJson = readFileSync(
  path.resolve(__dirname, '../../../../../..', LADDER_REPO_PATH),
  'utf8'
);

/** A fake git: `answers` maps a subcommand to its stdout, or to an Error to reject with. */
const fakeGit =
  (answers: Record<string, string | Error>): RunGit =>
  async ([command]) => {
    const answer = answers[command] ?? new Error(`unexpected git ${command}`);
    if (answer instanceof Error) throw answer;
    return answer;
  };

/** The ref resolves to commit `sha` and the ladder file exists there. */
const atCommit = {
  'rev-parse': 'sha\n',
  'ls-tree': `100644 blob 1a2b3c\t${LADDER_REPO_PATH}\n`,
};

describe('readBaseline', () => {
  it('throws BaselineRefError naming the ref and fetch-depth when the ref is missing', async () => {
    const runGit = fakeGit({ 'rev-parse': new Error('exit 1') });
    const result = readBaseline({ ref: 'no-such-ref', runGit });
    await expect(result).rejects.toThrow(BaselineRefError);
    await expect(result).rejects.toThrow(/no-such-ref.*fetch-depth/);
  });

  it('returns null when the ladder file is absent at the ref', async () => {
    const runGit = fakeGit({ ...atCommit, 'ls-tree': '' });
    expect(await readBaseline({ ref: 'HEAD', runGit })).toEqual({
      commit: 'sha',
      ladder: null,
    });
  });

  it('rejects, never returns null, when git fails while looking for the file', async () => {
    const runGit = fakeGit({ ...atCommit, 'ls-tree': new Error('fatal') });
    await expect(readBaseline({ ref: 'HEAD', runGit })).rejects.toThrow(
      'fatal'
    );
  });

  it('parses the ladder found at the ref', async () => {
    const runGit = fakeGit({ ...atCommit, show: ladderJson });
    const { commit, ladder } = await readBaseline({ ref: 'HEAD', runGit });
    expect([commit, ladder]).toEqual(['sha', JSON.parse(ladderJson)]);
  });

  it('throws, naming ref:path, when the baseline file is not JSON', async () => {
    const runGit = fakeGit({ ...atCommit, show: '{ nope' });
    await expect(readBaseline({ ref: 'HEAD', runGit })).rejects.toThrow(
      'HEAD:.ai/control-ladder.json is not valid JSON'
    );
  });
});

describe('gitUserName', () => {
  it('returns the trimmed name', async () => {
    expect(await gitUserName({ runGit: fakeGit({ config: 'Owner\n' }) })).toBe(
      'Owner'
    );
  });

  it('throws when the name is empty or unset', async () => {
    await expect(
      gitUserName({ runGit: fakeGit({ config: '\n' }) })
    ).rejects.toThrow('git config user.name is not set');
    await expect(
      gitUserName({ runGit: fakeGit({ config: new Error('exit 1') }) })
    ).rejects.toThrow('git config user.name is not set');
  });
});
