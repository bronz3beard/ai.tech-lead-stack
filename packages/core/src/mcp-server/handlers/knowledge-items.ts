import { CallToolResult } from '@modelcontextprotocol/sdk/types';
import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { KiService, MAX_LIST_LIMIT } from 'knowledge-items';
import { z } from 'zod';
import { FileSystemService } from '../../lib/skills/fs-service.js';
import { agentRepoRoot } from '../git-context.js';

const listArgs = z.object({
  projectName: z.string().optional(),
  limit: z.number().int().min(1).max(MAX_LIST_LIMIT).optional(),
  offset: z.number().int().min(0).optional(),
});

export class KnowledgeHandlers {
  private kiService: KiService;
  private fsService: FileSystemService;
  /** The MCP client's roots (set by index.ts through Handlers). */
  private clientRoots: () => Promise<string[]>;

  constructor(deps: {
    kiService: KiService;
    fsService: FileSystemService;
    clientRoots: () => Promise<string[]>;
  }) {
    this.kiService = deps.kiService;
    this.fsService = deps.fsService;
    this.clientRoots = deps.clientRoots;
  }

  /**
   * The project an item is tagged with when the caller gives none: the one
   * folder the editor names (MCP roots), else the project above the folder the
   * server runs in; its package.json name, else its folder name. No tag for
   * the home folder itself, so a user name never lands in an item.
   */
  private async defaultProjectName(): Promise<string | undefined> {
    const root =
      agentRepoRoot(await this.clientRoots()) ??
      (await this.fsService.findProjectRoot(process.cwd()));
    if (!root || path.resolve(root) === path.resolve(os.homedir())) return;
    try {
      const pkg = JSON.parse(
        await fs.readFile(path.join(root, 'package.json'), 'utf-8')
      );
      if (typeof pkg.name === 'string' && pkg.name) return pkg.name;
    } catch {
      // No readable package.json: the folder name.
    }
    return path.basename(root);
  }

  /*
   * Logic for the 'list_knowledge_items' tool.
   */
  async handleListKnowledgeItems(
    args: Record<string, unknown>
  ): Promise<CallToolResult> {
    const parsed = listArgs.safeParse(args);
    if (!parsed.success)
      return {
        content: [{ type: 'text', text: z.prettifyError(parsed.error) }],
        isError: true,
      };
    try {
      const { items, total, nextOffset } =
        await this.kiService.listKnowledgeItemsReport(parsed.data);
      const content: CallToolResult['content'] = [
        { type: 'text', text: JSON.stringify(items, null, 2) },
      ];
      if (nextOffset !== null)
        content.push({
          type: 'text',
          text: `Listed ${items.length} of ${total} items; call again with offset ${nextOffset} for more.`,
        });
      return { content };
    } catch (error: any) {
      return {
        content: [
          {
            type: 'text',
            text: `Failed to list Knowledge Items: ${error.message}`,
          },
        ],
        isError: true,
      };
    }
  }

  /**
   * Logic for the 'approve_knowledge_item' tool.
   */
  async handleApproveKnowledgeItem(
    args: Record<string, unknown>
  ): Promise<CallToolResult> {
    try {
      const slug = args.slug as string;
      const status = args.status as 'draft' | 'human-approved' | 'rejected';
      const by = typeof args.by === 'string' ? args.by : undefined;

      await this.kiService.setApproval(slug, status, by);

      return {
        content: [
          {
            type: 'text',
            text: `Successfully updated approval status for '${slug}' to '${status}'.`,
          },
        ],
      };
    } catch (error: any) {
      return {
        content: [
          {
            type: 'text',
            text: `Failed to approve Knowledge Item: ${error.message}`,
          },
        ],
        isError: true,
      };
    }
  }

  /**
   * Logic for the 'read_knowledge_item' tool.
   */
  async handleReadKnowledgeItem(args: Record<string, unknown>) {
    const slug = args.slug as string;
    const item = await this.kiService.readKnowledgeItem(slug);

    if (!item) {
      return {
        content: [
          { type: 'text', text: `Error: Knowledge item "${slug}" not found.` },
        ],
        isError: true,
      };
    }

    let text = `# ${item.slug}\n\n`;
    text += `Summary: ${item.metadata.summary}\n`;
    text += `Project: ${item.metadata.projectName || 'global'}\n`;
    text += `Created: ${item.metadata.createdAt}\n`;
    text += `Updated: ${item.metadata.updatedAt}\n\n`;

    if (item.metadata.references?.length) {
      text += `## References\n${item.metadata.references.map((r) => `- ${r}`).join('\n')}\n\n`;
    }

    text += `## Artifacts\n\n`;
    for (const artifact of item.artifacts) {
      text += `### ${artifact.name}\n\n\`\`\`\n${artifact.content}\n\`\`\`\n\n`;
    }

    return {
      content: [{ type: 'text', text }],
      isError: false,
    };
  }

  /**
   * Logic for the 'create_knowledge_item' tool.
   */
  async handleCreateKnowledgeItem(args: Record<string, unknown>) {
    const slug = args.slug as string;
    const summary = args.summary as string;
    const artifacts = args.artifacts as { name: string; content: string }[];
    const references = args.references as string[] | undefined;
    const tags = args.tags as string[] | undefined;
    const projectName =
      (args.projectName as string | undefined) ||
      (await this.defaultProjectName());

    const item = await this.kiService.upsertKnowledgeItem({
      slug,
      summary,
      artifacts,
      references,
      tags,
      projectName,
    });

    return {
      content: [
        {
          type: 'text',
          text: `Successfully created/updated knowledge item: ${item.slug} (Project: ${item.metadata.projectName || 'global'})`,
        },
      ],
      isError: false,
    };
  }
}
