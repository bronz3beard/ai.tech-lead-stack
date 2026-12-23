/**
 * @file skill-text.mjs
 * @description The text of one toolbox skill, for the scripts that ship in
 * the npm package and check a document against a template skill
 * (check-story, check-slice). A clone has the skill's source file. The npm
 * package has no skill file, only the pack `.ai/skills.pack`: line 1 a
 * notice, line 2 `sha256:<hex>` of the JSON, line 3 base64 of gzip of a JSON
 * list of `{ name, folder, sha256, text }` (written by
 * packages/core/src/lib/skills/skill-pack.ts). Node built-ins only.
 */

import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

const at = (rel) => fileURLToPath(new URL(`../../.ai/${rel}`, import.meta.url));

/**
 * @param {string} name A skill in `.ai/skills`, without `.md`.
 * @returns {string} The skill's Markdown.
 * @throws {Error} When neither the source file nor the pack holds it.
 */
export function skillText(name) {
  const source = at(`skills/${name}.md`);
  if (existsSync(source)) return readFileSync(source, 'utf8');
  const [, hash, body = ''] = readFileSync(at('skills.pack'), 'utf8').split(
    '\n'
  );
  const json = gunzipSync(Buffer.from(body, 'base64')).toString('utf8');
  if (hash !== `sha256:${createHash('sha256').update(json).digest('hex')}`)
    throw new Error(
      'skills.pack does not match its hash; install the package again'
    );
  const found = JSON.parse(json).find(
    (s) => s.name === name && s.folder === 'skills'
  );
  if (!found) throw new Error(`the skill pack holds no skill named ${name}`);
  return found.text;
}
