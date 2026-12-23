import * as fs from 'fs/promises';
import * as path from 'path';
import * as os from 'os';
import { KiMetadata, KnowledgeItem, UpsertKiInput } from './ki-types';

/** The folder Antigravity keeps its own knowledge items in. */
const antigravityKnowledge = (): string =>
  path.join(os.homedir(), '.gemini', 'antigravity', 'knowledge');

/**
 * @desc The knowledge-item store folder: `KI_HOME` when set (an absolute
 * path), else `~/.knowledge-items`. The one place it is resolved.
 */
export function resolveKiHome(): string {
  const fromEnv = process.env.KI_HOME;
  if (!fromEnv) return path.join(os.homedir(), '.knowledge-items');
  if (!path.isAbsolute(fromEnv)) {
    throw new Error(
      'KI_HOME must be an absolute path. Set it to a full path, or unset it to use ~/.knowledge-items.'
    );
  }
  return path.normalize(fromEnv);
}

/** A slug is a folder name: lowercase letters, digits and hyphens (LMO's rule). */
const SLUG = /^[a-z0-9][a-z0-9-]{0,99}$/;

function assertSlug(slug: string): void {
  if (SLUG.test(slug)) return;
  throw new Error(
    `Not a valid knowledge item slug: ${JSON.stringify(slug)}. Use lowercase letters, digits and hyphens, starting with a letter or digit, at most 100 characters.`
  );
}

/**
 * @desc KiService handles all operations for Knowledge Items.
 */
export class KiService {
  constructor(private readonly baseDir: string = antigravityKnowledge()) {}

  /**
   * @desc Ensures the base directory exists
   */
  private async ensureBaseDir() {
    try {
      await fs.mkdir(this.baseDir, { recursive: true });
    } catch (error) {
      console.error('Failed to create KI base directory:', error);
    }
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
    await this.ensureBaseDir();
    try {
      const entries = await fs.readdir(this.baseDir, { withFileTypes: true });
      const slugs = entries.filter((e) => e.isDirectory()).map((e) => e.name);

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

    try {
      const metadataRaw = await fs.readFile(metadataPath, 'utf-8');
      const metadata: KiMetadata = JSON.parse(metadataRaw);

      const artifactFiles = await fs.readdir(artifactsDir);
      const artifacts: { name: string; content: string }[] = [];

      for (const file of artifactFiles) {
        const content = await fs.readFile(
          path.join(artifactsDir, file),
          'utf-8'
        );
        artifacts.push({ name: file, content });
      }

      return {
        slug,
        metadata,
        artifacts,
      };
    } catch (error) {
      console.error(`Failed to read knowledge item ${slug}:`, error);
      return null;
    }
  }

  /**
   * @desc Creates or updates a knowledge item
   */
  async upsertKnowledgeItem(input: UpsertKiInput): Promise<KnowledgeItem> {
    await this.ensureBaseDir();
    const kiPath = this.itemDir(input.slug);
    const artifactsDir = path.join(kiPath, 'artifacts');

    await fs.mkdir(artifactsDir, { recursive: true });

    // Check for existing metadata to preserve createdAt and approval
    let createdAt = new Date().toISOString();
    let existingApproval: KiMetadata['approval'] = undefined;
    try {
      const existingRaw = await fs.readFile(
        path.join(kiPath, 'metadata.json'),
        'utf-8'
      );
      const existing: KiMetadata = JSON.parse(existingRaw);
      createdAt = existing.createdAt;
      existingApproval = existing.approval;
    } catch {
      // New item
    }

    const metadata: KiMetadata = {
      summary: input.summary,
      createdAt,
      updatedAt: new Date().toISOString(),
      projectName: input.projectName,
      references: input.references,
      tags: input.tags,
      approval:
        input.approval !== undefined ? input.approval : existingApproval,
    };

    // Write metadata
    await fs.writeFile(
      path.join(kiPath, 'metadata.json'),
      JSON.stringify(metadata, null, 2)
    );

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
    const metadataPath = path.join(this.itemDir(slug), 'metadata.json');

    const existingRaw = await fs.readFile(metadataPath, 'utf-8');
    const existing: KiMetadata = JSON.parse(existingRaw);

    existing.approval = {
      status,
      by,
      timestamp: new Date().toISOString(),
    };
    existing.updatedAt = new Date().toISOString();

    await fs.writeFile(metadataPath, JSON.stringify(existing, null, 2));
  }
}
