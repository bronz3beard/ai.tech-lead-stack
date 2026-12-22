// Skills and tools write their files under `<project>/.tls/output/<skill>/`,
// never under `.ai`, which a linked project shares with every project linked
// to the same toolbox clone. Git ignores `.tls/` through its own
// `.tls/.gitignore`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';

const root = new URL('../../', import.meta.url);
const read = (rel) => fs.readFileSync(new URL(rel, root), 'utf8');
// Markdown wraps lines and quotes them with `>`: compare the words only.
const flat = (text) => text.replace(/\s*\n[\s>]*/g, ' ');
const IGNORE =
  'If `.tls/.gitignore` is missing, create it holding the one line `*`';
// The skills whose agent writes the files itself, so the skill tells it about
// the ignore file.
const WRITERS = ['show-it', 'show-it-deep'];

for (const skill of WRITERS)
  test(`${skill} writes under .tls/output/${skill}/ only, with its ignore file`, () => {
    for (const file of [
      `.ai/skills/${skill}.md`,
      `.agents/workflows/${skill}.md`,
    ]) {
      const text = read(file);
      assert.ok(!text.includes('.ai/output'), `${file} names .ai/output`);
      assert.ok(text.includes(`.tls/output/${skill}/`), `${file}: no folder`);
    }
    assert.ok(
      flat(read(`.ai/skills/${skill}.md`)).includes(IGNORE),
      `${skill}: no ignore file`
    );
  });

// An agent saves with its own file tool, which follows a link: every file that
// tells it to make the ignore file also tells it to check for links first.
const LINK_RULE =
  'is a link, save nothing: tell the user to remove or rename it';

test('every skill whose agent writes in .tls checks for links first', () => {
  const unguarded = ['.ai', '.agents']
    .flatMap(files)
    .filter((file) => !SKIPPED.test(file))
    .map((file) => [file, flat(read(file))])
    .filter(([, text]) => /create it holding the one line `\*`/.test(text))
    .filter(([, text]) => !text.includes(LINK_RULE))
    .map(([file]) => file);
  assert.deepEqual(unguarded, []);
});

// Skills whose tool makes the ignore file: their write scope names it too.
for (const skill of ['ai-impact-baseline', 'eval-harness'])
  test(`${skill} names the ignore file in its write scope`, () => {
    const text = flat(read(`.ai/skills/${skill}.md`));
    assert.ok(
      text.includes('and `.tls/.gitignore` when it is missing'),
      `${skill}: the write scope does not name .tls/.gitignore`
    );
  });

// Every other place that names an output folder: none is under `.ai/output`,
// `.ai/evidence` or `.ai/tmp`. `docs/web-app.md` is the web app's (recorded for its own
// plan); tests may name the old folders to check they are gone.
const SCANNED = ['.ai', '.agents', 'docs', 'scripts', 'packages/core'];
const OLD = ['.ai/output', '.ai/evidence', '.ai/tmp'];
const SKIPPED = /(^|\/)(__tests__|node_modules)\/|^docs\/web-app\.md$/;
const files = (dir) =>
  fs
    .readdirSync(new URL(dir, root), { withFileTypes: true })
    .flatMap((entry) => {
      const rel = `${dir}/${entry.name}`;
      if (entry.isSymbolicLink()) return [];
      if (entry.isDirectory()) return files(rel);
      return /\.(md|mjs|ts|json|sh)$/.test(entry.name) ? [rel] : [];
    });

// The upgrade note names them as `<clone>/...`, to be deleted: not a use.
const uses = (file) => read(file).replace(/<clone>\/\.ai\/\S+/g, '');

test('no skill, launcher, doc or script names an output folder under .ai', () => {
  const named = [...SCANNED.flatMap(files), 'README.md', 'ONBOARDING.md']
    .filter((file) => !SKIPPED.test(file))
    .filter((file) => OLD.some((old) => uses(file).includes(old)));
  assert.deepEqual(named, []);
});

// The old folders hold nothing of the toolbox's own, so a user can delete them
// in a clone. Read with git: an old untracked copy may still be there.
test('the toolbox tracks no file under the old folders', () => {
  const tracked = spawnSync('git', ['ls-files', '--', ...OLD], {
    cwd: new URL(root),
    encoding: 'utf8',
  });
  assert.equal(tracked.status, 0, tracked.stderr);
  // A file deleted but not yet committed is gone.
  const kept = tracked.stdout
    .split('\n')
    .filter((file) => file && fs.existsSync(new URL(file, root)));
  assert.deepEqual(kept, []);
});

// Users of an older version are told the old data in their clone can go.
test('the install guide says the old folders in a clone can be deleted', () => {
  const text = flat(read('docs/install-and-uninstall.md'));
  for (const old of [...OLD, '.ai/.mission-alignment.json'])
    assert.ok(text.includes(`<clone>/${old}`), `the guide lacks ${old}`);
  assert.ok(text.includes('can be deleted'), 'the guide does not say so');
});

// A cloned repository can hold links in `.tls`; users are told what happens.
test('the install guide says who never writes, deletes or reads through a link in .tls, and what is left', () => {
  const text = flat(read('docs/install-and-uninstall.md'));
  assert.ok(
    text.includes(
      "The MCP server and the stack tool scripts never write or delete through a link in `.tls`, and eval-harness reads its files there only when they are plain files; skills that save with the agent's own file tool check for links first."
    ),
    'the guide does not name who'
  );
  assert.ok(
    text.includes('Some other reads there still follow a link'),
    'the guide does not name the reads left'
  );
  assert.ok(
    text.includes('A repository you clone cannot do that on its own'),
    'the guide does not name the swap race'
  );
});
