/**
 * The skill pack: the one file the npm package carries its skills in
 * (`.ai/skills.pack`), so no skill text sits on disk as a readable `.md`.
 * Line 1 is a plain notice, line 2 is `sha256:<hex>` of the decoded JSON, and
 * the rest is base64 of gzip of a JSON list of `{ name, folder, sha256, text }`.
 * A clone has no pack: the same list is built in memory from the sources and
 * never written. This is not secrecy (the skills are open source); it removes
 * every readable copy except the server.
 */
import { createHash } from 'crypto';
import * as path from 'path';
import { promisify } from 'util';
import { gunzip, gzip } from 'zlib';

export const PACK_NOTICE =
  'Packed tech-lead-stack skills. Not readable. Load a skill with the MCP tool get_skills.';
/** The skill folders under `.ai`, in the order a name is looked up. */
export const SKILL_FOLDERS = ['skills', 'pm-skills', 'hr-skills'];

export interface PackedSkill {
  name: string;
  folder: string;
  sha256: string;
  text: string;
}

const sha256 = (text: string) =>
  createHash('sha256').update(text).digest('hex');

export const packPath = (root: string) => path.join(root, '.ai', 'skills.pack');

export async function encodePack(skills: PackedSkill[]): Promise<string> {
  const json = JSON.stringify(skills);
  const body = (await promisify(gzip)(json)).toString('base64');
  return `${PACK_NOTICE}\nsha256:${sha256(json)}\n${body}\n`;
}

/** Throws when the pack cannot be decoded or does not match its hash line. */
export async function decodePack(pack: string): Promise<PackedSkill[]> {
  const [, hash, body = ''] = pack.split('\n');
  const json = await promisify(gunzip)(Buffer.from(body, 'base64')).then(
    (buffer) => buffer.toString('utf8'),
    () => null
  );
  if (json === null || hash !== `sha256:${sha256(json)}`)
    throw new Error(
      'skills.pack does not match its hash; install the package again'
    );
  return JSON.parse(json) as PackedSkill[];
}
