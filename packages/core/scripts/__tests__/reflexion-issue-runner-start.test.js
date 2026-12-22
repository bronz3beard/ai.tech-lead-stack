/** @jest-environment node */
const { spawnSync } = require('child_process');
const path = require('path');

describe('the issue runner', () => {
  // The workflow starts it with plain `node`, inside a package whose
  // package.json says "type": "module". Jest compiles files itself, so only a
  // real start shows whether node can load it.
  it('starts under plain node, as the workflow runs it', () => {
    const run = spawnSync(
      process.execPath,
      [path.join(__dirname, '../reflexion-issue-runner.cjs')],
      { encoding: 'utf8', env: { PATH: process.env.PATH } }
    );

    expect(run.stderr).toBe(
      'GITHUB_EVENT_PATH is not set or file does not exist.\n'
    );
    expect(run.status).toBe(1);
  });

  it('is started by the workflow under the name it has', () => {
    const workflow = require('fs').readFileSync(
      path.join(
        __dirname,
        '../../../../.github/workflows/reflexion-issue-runner.yml'
      ),
      'utf8'
    );

    expect(workflow).toContain('run: node scripts/reflexion-issue-runner.cjs');
  });
});
