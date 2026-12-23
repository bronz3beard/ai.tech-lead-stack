import { randomBytes } from 'crypto';
import type { Dirent } from 'fs';
import * as fs from 'fs/promises';
import * as path from 'path';
import * as os from 'os';
import { KiMetadata, KnowledgeItem, UpsertKiInput } from './ki-types';

/** A `KI_HOME` that cannot be used; callers that only read may go on without items. */
export class KiHomeError extends Error {}

/**
 * @desc The knowledge-item store folder: `KI_HOME` when set (an absolute
 * path), else `~/.knowledge-items`. The one place it is resolved.
 */
export function resolveKiHome(): string {
  const fromEnv = process.env.KI_HOME;
  if (!fromEnv) return path.join(os.homedir(), '.knowledge-items');
  if (!path.isAbsolute(fromEnv)) {
    throw new KiHomeError(
      'KI_HOME must be an absolute path. Set it to a full path, or unset it to use ~/.knowledge-items.'
    );
  }
  return path.normalize(fromEnv);
}

/** A slug is a folder name: lowercase letters, digits and hyphens (LMO's rule). */
const SLUG = /^[a-z0-9][a-z0-9-]{0,99}$/;
export const isKiSlug = (name: string): boolean => SLUG.test(name);

function assertSlug(slug: string): void {
  if (isKiSlug(slug)) return;
  throw new Error(
    `Not a valid knowledge item slug: ${JSON.stringify(slug)}. Use lowercase letters, digits and hyphens, starting with a letter or digit, at most 100 characters.`
  );
}

function assertArtifactName(name: string): void {
  if (name && name === path.basename(name) && name !== '..') return;
  throw new Error(
    `Not a valid artifact name: ${JSON.stringify(name)}. Use a plain file name such as notes.md.`
  );
}

/** A link (or folder) where an artifact should be: it could point at any file. */
const notPlainFile = (o: { slug: string; name: string; action: string }) =>
  new Error(
    `${o.slug}/artifacts/${o.name} is not a plain file (a link or a folder), so the item was not ${o.action}. Knowledge items hold plain files only; remove it first.`
  );

const missing = (error: NodeJS.ErrnoException) => {
  if (error.code === 'ENOENT') return undefined;
  throw error;
};

/**
 * Writes an item's metadata.json whole or not at all: a temp file in the item
 * folder, then a rename over the old file. Never follows a link there.
 */
async function writeMetadata(dir: string, metadata: object): Promise<void> {
  const temp = path.join(dir, `.metadata-${randomBytes(6).toString('hex')}`);
  try {
    await fs.writeFile(temp, JSON.stringify(metadata, null, 2));
    await fs.rename(temp, path.join(dir, 'metadata.json'));
  } catch (error) {
    await fs.rm(temp, { force: true });
    throw error;
  }
}

/** An item's metadata.json as an object; never silently replaced. */
function metadataObject(raw: string, slug: string): Partial<KiMetadata> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    parsed = undefined;
  }
  if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed))
    return parsed as Partial<KiMetadata>;
  throw new Error(
    `${slug}/metadata.json is not a JSON object, so the item was not changed. Fix or remove that file first.`
  );
}

/**
 * @desc KiService handles all operations for Knowledge Items.
 */
export class KiService {
  /** `store` is for tests; the default is resolved at each call. */
  constructor(private readonly store?: string) {}

  /** The store folder (`KI_HOME`); a bad `KI_HOME` fails only these tools. */
  private get baseDir(): string {
    return this.store ?? resolveKiHome();
  }

  /** The item's folder, after its slug is checked. */
  private itemDir(slug: string): string {
    assertSlug(slug);
    return path.join(this.baseDir, slug);
  }

  /**
   * @desc Lists all knowledge items, optionally filtered by project
   */
  async listKnowledgeItems(
    projectName?: string
  ): Promise<{ slug: string; summary: string; projectName?: string }[]> {
    try {
      const entries = await fs.readdir(this.baseDir, { withFileTypes: true });
      // Only slug folders: a copy in progress sits in a `.copy-*` folder.
      const slugs = entries
        .filter((e) => e.isDirectory() && isKiSlug(e.name))
        .map((e) => e.name);

      const results: { slug: string; summary: string; projectName?: string }[] =
        [];

      for (const slug of slugs) {
        try {
          const metadataPath = path.join(this.baseDir, slug, 'metadata.json');
          const metadataRaw = await fs.readFile(metadataPath, 'utf-8');
          const metadata: KiMetadata = JSON.parse(metadataRaw);

          if (projectName && metadata.projectName !== projectName) {
            continue;
          }

          results.push({
            slug,
            summary: metadata.summary,
            projectName: metadata.projectName,
          });
        } catch {
          // Skip malformed KIs
          continue;
        }
      }

      return results;
    } catch (error) {
      // No store folder yet: knowledge items are optional.
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      console.error('Failed to list knowledge items:', error);
      return [];
    }
  }

  /**
   * @desc Reads a single knowledge item
   */
  async readKnowledgeItem(slug: string): Promise<KnowledgeItem | null> {
    const kiPath = this.itemDir(slug);
    const metadataPath = path.join(kiPath, 'metadata.json');
    const artifactsDir = path.join(kiPath, 'artifacts');

    let metadata: KiMetadata;
    let files: Dirent[];
    try {
      metadata = JSON.parse(await fs.readFile(metadataPath, 'utf-8'));
      files = await fs.readdir(artifactsDir, { withFileTypes: true });
    } catch (error) {
      // No such item (or no store): items are optional, so say nothing.
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT')
        console.error(`Failed to read knowledge item ${slug}:`, error);
      return null;
    }
    const notPlain = files.find((file) => !file.isFile());
    if (notPlain)
      throw notPlainFile({ slug, name: notPlain.name, action: 'read' });

    try {
      const artifacts: { name: string; content: string }[] = [];
      for (const file of files) {
        const content = await fs.readFile(
          path.join(artifactsDir, file.name),
          'utf-8'
        );
        artifacts.push({ name: file.name, content });
      }
      return { slug, metadata, artifacts };
    } catch (error) {
      console.error(`Failed to read knowledge item ${slug}:`, error);
      return null;
    }
  }

  /**
   * @desc Creates or updates a knowledge item
   */
  async upsertKnowledgeItem(input: UpsertKiInput): Promise<KnowledgeItem> {
    const kiPath = this.itemDir(input.slug);
    input.artifacts.forEach((artifact) => assertArtifactName(artifact.name));
    const artifactsDir = path.join(kiPath, 'artifacts');

    // Keep every field this call does not change (another writer's
    // `decision`, say): an update merges into the existing metadata.
    const raw = await fs
      .readFile(path.join(kiPath, 'metadata.json'), 'utf-8')
      .catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return undefined; // a new item
        throw error;
      });
    const existing = raw === undefined ? {} : metadataObject(raw, input.slug);
    for (const { name } of input.artifacts) {
      const entry = await fs
        .lstat(path.join(artifactsDir, name))
        .catch(missing);
      if (entry && !entry.isFile())
        throw notPlainFile({ slug: input.slug, name, action: 'changed' });
    }
    await fs.mkdir(artifactsDir, { recursive: true });

    const now = new Date().toISOString();
    const metadata: KiMetadata = {
      ...existing,
      summary: input.summary,
      createdAt: existing.createdAt ?? now,
      updatedAt: now,
    };
    if (input.projectName !== undefined)
      metadata.projectName = input.projectName;
    if (input.references !== undefined) metadata.references = input.references;
    if (input.tags !== undefined) metadata.tags = input.tags;
    if (input.approval !== undefined) metadata.approval = input.approval;

    await writeMetadata(kiPath, metadata);

    // Write artifacts
    for (const artifact of input.artifacts) {
      await fs.writeFile(
        path.join(artifactsDir, artifact.name),
        artifact.content
      );
    }

    return {
      slug: input.slug,
      metadata,
      artifacts: input.artifacts,
    };
  }

  /**
   * @desc Sets the approval state of a knowledge item
   */
  async setApproval(
    slug: string,
    status: 'draft' | 'human-approved' | 'rejected',
    by?: string
  ): Promise<void> {
    const dir = this.itemDir(slug);
    const metadataPath = path.join(dir, 'metadata.json');

    const existingRaw = await fs.readFile(metadataPath, 'utf-8');
    const existing = metadataObject(existingRaw, slug);

    existing.approval = {
      status,
      by,
      timestamp: new Date().toISOString(),
    };
    existing.updatedAt = new Date().toISOString();

    await writeMetadata(dir, existing);
  }
}
