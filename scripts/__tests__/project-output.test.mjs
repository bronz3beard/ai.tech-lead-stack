// D80: skills write their files under `<project>/.tls/output/<skill>/`, never
// under `.ai`, which a linked project shares with every project linked to the
// same toolbox clone. Git ignores `.tls/` through its own `.tls/.gitignore`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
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
