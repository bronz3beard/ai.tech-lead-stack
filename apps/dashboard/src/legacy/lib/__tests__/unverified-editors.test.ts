import { readFileSync } from 'node:fs';
import path from 'node:path';
import { UNVERIFIED_EDITORS } from '../unverified-editors';

/** The editors docs/web-app.md lists as recording `unverified` or `agent`, never `user`. */
function documentedEditors(): string[] {
  const doc = readFileSync(path.join(__dirname, '../../../../../../docs/web-app.md'), 'utf8');
  return doc
    .split('\n')
    .filter((line) => line.startsWith('|') && line.includes('`unverified` or `agent`'))
    .flatMap((line) => line.split('|')[1].split(','))
    .map((name) => name.trim());
}

describe('UNVERIFIED_EDITORS', () => {
  it('names exactly the editors the docs say cannot prove a person picked the command', () => {
    const documented = documentedEditors();
    expect(documented.length).toBeGreaterThan(0);
    expect(UNVERIFIED_EDITORS.map((e) => e.editor).sort()).toEqual(documented.sort());
  });

  it('gives every editor a reason', () => {
    for (const { why } of UNVERIFIED_EDITORS) expect(why.length).toBeGreaterThan(10);
  });
});
