import { CallToolResult } from '@modelcontextprotocol/sdk/types';
import * as os from 'os';
import {
  deriveProjectName,
  KiError,
  KiService,
  MAX_LIST_LIMIT,
  type KnowledgeItem,
} from 'knowledge-items';
import { z } from 'zod';
import { FileSystemService } from '../../lib/skills/fs-service.js';
import { agentRepoRoot } from '../git-context.js';
import { withoutNulls } from './without-nulls.js';

const slugArg = z.string().min(1);
const readArgs = z.object({ slug: slugArg });
const approveArgs = z.object({
  slug: slugArg,
  status: z.enum(['draft', 'human-approved', 'rejected']),
  by: z.string().optional(),
});
const createArgs = z.object({
  slug: slugArg,
  summary: z.string().min(1),
  artifacts: z.array(
    z.object({ name: z.string().min(1), content: z.string() })
  ),
  references: z.array(z.string()).optional(),
  tags: z.array(z.string()).optional(),
  projectName: z.string().optional(),
});
const listArgs = z.object({
  projectName: z.string().optional(),
  limit: z.number().int().min(1).max(MAX_LIST_LIMIT).optional(),
  offset: z.number().int().min(0).optional(),
});

/**
 * A failed item tool's text. Never the store's path, which holds the user's
 * name: the package's `withoutPath` wording, and `~` for the home folder.
 */
function failed(what: string, error: unknown): CallToolResult {
  const message =
    error instanceof KiError
      ? (error.withoutPath ?? error.message)
      : error instanceof Error
        ? error.message
        : String(error);
  const text = `Failed to ${what}: ${message.split(os.homedir()).join('~')}`;
  return { content: [{ type: 'text', text }], isError: true };
}

/** Arguments of the wrong shape: which one, and why. Nothing was read or saved. */
const refused = (error: z.ZodError): CallToolResult => ({
  content: [{ type: 'text', text: z.prettifyError(error) }],
  isError: true,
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
   * server runs in, named by the package's `deriveProjectName` (the nearest
   * package.json name, else the folder name). No tag for the home folder
   * itself, so a user name never lands in an item.
   */
  private async defaultProjectName(): Promise<string | undefined> {
    const root =
      agentRepoRoot(await this.clientRoots()) ??
      (await this.fsService.findProjectRoot(process.cwd()));
    return root ? deriveProjectName(root) : undefined;
  }

  /*
   * Logic for the 'list_knowledge_items' tool.
   */
  async handleListKnowledgeItems(
    args: Record<string, unknown>
  ): Promise<CallToolResult> {
    const parsed = listArgs.safeParse(withoutNulls(args));
    if (!parsed.success) return refused(parsed.error);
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
    } catch (error) {
      return failed('list knowledge items', error);
    }
  }

  /**
   * Logic for the 'approve_knowledge_item' tool.
   */
  async handleApproveKnowledgeItem(
    args: Record<string, unknown>
  ): Promise<CallToolResult> {
    const parsed = approveArgs.safeParse(withoutNulls(args));
    if (!parsed.success) return refused(parsed.error);
    const { slug, status, by } = parsed.data;
    try {
      await this.kiService.setApproval(slug, status, by);

      return {
        content: [
          {
            type: 'text',
            text: `Successfully updated approval status for '${slug}' to '${status}'.`,
          },
        ],
      };
    } catch (error) {
      // The package refuses an item whose files do not match its contentHash.
      // Its last sentence names its own command line, which tls users lack.
      const item = await this.kiService
        .readKnowledgeItem(slug)
        .catch(() => null);
      if (error instanceof KiError && item?.integrity === 'mismatch')
        return failed(
          'approve knowledge item',
          new Error(
            `"${slug}" was not changed: its summary or artifacts do not match its contentHash, so nobody can tell what would be approved. Read it, check the text, save it again with create_knowledge_item (same slug), then approve.`
          )
        );
      return failed('approve knowledge item', error);
    }
  }

  /**
   * Logic for the 'read_knowledge_item' tool.
   */
  async handleReadKnowledgeItem(
    args: Record<string, unknown>
  ): Promise<CallToolResult> {
    const parsed = readArgs.safeParse(args);
    if (!parsed.success) return refused(parsed.error);
    const { slug } = parsed.data;
    let item: KnowledgeItem | null;
    try {
      item = await this.kiService.readKnowledgeItem(slug);
    } catch (error) {
      return failed('read knowledge item', error);
    }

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
    if (item.integrity === 'mismatch')
      text += `Warning: its summary or artifacts do not match its contentHash: they were changed outside the tools, or an update was cut short. It is not approved; have a person check it.\n\n`;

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
  async handleCreateKnowledgeItem(
    args: Record<string, unknown>
  ): Promise<CallToolResult> {
    const parsed = createArgs.safeParse(withoutNulls(args));
    if (!parsed.success) return refused(parsed.error);
    const { slug, summary, artifacts, references, tags } = parsed.data;
    const projectName =
      parsed.data.projectName || (await this.defaultProjectName());

    let item: KnowledgeItem;
    try {
      item = await this.kiService.upsertKnowledgeItem({
        slug,
        summary,
        artifacts,
        references,
        tags,
        projectName,
      });
    } catch (error) {
      return failed('save knowledge item', error);
    }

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
