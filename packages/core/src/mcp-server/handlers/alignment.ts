import { z } from 'zod';
import { AlignmentService } from '../../lib/skills/alignment-service.js';

const alignmentArgs = z.object({
  agent: z.string().min(1),
  projectName: z.string().min(1),
});

export class AlignmentHandlers {
  constructor(private alignmentService: AlignmentService) {}

  /**
   * Logic for the 'verify_mission_alignment' tool.
   */
  async handleVerifyMissionAlignment(args: Record<string, unknown>) {
    const parsed = alignmentArgs.safeParse(args);
    if (!parsed.success) {
      return {
        content: [
          {
            type: 'text',
            text: 'Error: Please provide both "agent" and "projectName" to align.',
          },
        ],
        isError: true,
      };
    }

    const { agent, projectName } = parsed.data;
    try {
      const result = await this.alignmentService.recordAlignment(
        agent,
        projectName
      );
      return {
        content: [{ type: 'text', text: result }],
        isError: false,
      };
    } catch (error) {
      return {
        content: [
          {
            type: 'text',
            text: `Error: ${error instanceof Error ? error.message : String(error)}`,
          },
        ],
        isError: true,
      };
    }
  }
}
