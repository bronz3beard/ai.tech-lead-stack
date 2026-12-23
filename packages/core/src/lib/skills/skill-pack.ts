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
import * as fs from 'fs/promises';
import * as path from 'path';
import { promisify } from 'util';
import { gunzip, gzip } from 'zlib';
import { stripGuard } from './skill-guard';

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

const sources = new Map<string, { mtimeMs: number; skill: PackedSkill }>();

/**
 * The skills in a clone's source folders, without their guard lines, re-read
 * only when a file changed.
 */
export async function readSources(root: string): Promise<PackedSkill[]> {
  const perFolder = SKILL_FOLDERS.map(async (folder) => {
    const dir = path.join(root, '.ai', folder);
    const files = await fs.readdir(dir).catch(() => [] as string[]);
    const skills = files.filter((file) => file.endsWith('.md')).sort();
    return Promise.all(
      skills.map(async (file) => {
        const full = path.join(dir, file);
        const { mtimeMs } = await fs.stat(full);
        const cached = sources.get(full);
        if (cached?.mtimeMs === mtimeMs) return cached.skill;
        const text = stripGuard(await fs.readFile(full, 'utf8'));
        const name = path.basename(file, '.md');
        const skill = { name, folder, sha256: sha256(text), text };
        sources.set(full, { mtimeMs, skill });
        return skill;
      })
    );
  });
  return (await Promise.all(perFolder)).flat();
}

const packs = new Map<string, Promise<PackedSkill[]>>();

/** What the server serves from `root`: its pack (npm), else its sources (a clone). */
export async function loadSkills(root: string): Promise<PackedSkill[]> {
  const file = packPath(root);
  if (!packs.has(file)) {
    const pack = await fs.readFile(file, 'utf8').catch(() => null);
    if (pack === null) return readSources(root);
    packs.set(file, decodePack(pack));
  }
  return packs.get(file) as Promise<PackedSkill[]>;
}
