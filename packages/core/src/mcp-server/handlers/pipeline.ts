import { z } from 'zod';
import {
  assertKnownSkills,
  CLASS_OVERRIDES_ENV,
  LOCAL_MODEL_CLASS_ENV,
  parseClassOverrides,
  parseLocalModelClass,
} from '../../lib/skills/class-overrides.js';
import { FileSystemService } from '../../lib/skills/fs-service.js';
import { fitsLocalClass } from '../../lib/skills/local-availability.js';
import { Telemetry } from '../telemetry.js';
import { withoutNulls } from './without-nulls.js';

const pipelineArgs = z.object({
  intent: z.string().min(1),
  targets: z.array(z.string()).optional(),
  domain: z.string().optional(),
});

export class PipelineHandlers {
  constructor(
    private fsService: FileSystemService,
    private telemetry: Telemetry
  ) {}

  async handlePlanPipeline(args: Record<string, unknown>) {
    const parsed = pipelineArgs.safeParse(withoutNulls(args));
    if (!parsed.success) {
      return {
        content: [
          { type: 'text', text: `Error: ${z.prettifyError(parsed.error)}` },
        ],
        isError: true,
      };
    }
    const { intent, targets, domain } = parsed.data;

    const graph = await this.fsService.loadGraph();
    if (!graph || !graph.nodes) {
      return {
        content: [{ type: 'text', text: 'Error: graph not found.' }],
        isError: true,
      };
    }

    let classOverrides: ReturnType<typeof parseClassOverrides>;
    let localClass: ReturnType<typeof parseLocalModelClass>;
    try {
      localClass = parseLocalModelClass(process.env[LOCAL_MODEL_CLASS_ENV]);
      classOverrides = parseClassOverrides(process.env[CLASS_OVERRIDES_ENV]);
      assertKnownSkills(
        classOverrides,
        graph.nodes.map((n: any) => n.name)
      );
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

    const phases = ['intent', 'specify', 'plan', 'build', 'review', 'deploy'];
    const chain: string[] = [];

    let excludedDueToModelClass = false;
    for (const phase of phases) {
      const candidates = graph.nodes.filter((n: any) => {
        if (n.phase !== phase) return false;
        if (domain && n.domain && n.domain !== domain) return false;
        if (
          targets &&
          targets.length > 0 &&
          n.targets &&
          n.targets.length > 0
        ) {
          if (!targets.some((t: string) => n.targets.includes(t))) return false;
        }
        const floor = classOverrides.get(n.name) ?? n.minModelClass;
        if (!fitsLocalClass(floor, localClass)) {
          excludedDueToModelClass = true;
          return false;
        }
        return true;
      });

      if (candidates.length > 0) {
        const skills = candidates.map((c: any) => c.name).join(', ');
        const flow = graph.artifactFlow?.find((f: any) =>
          f.emittedBy?.includes(phase)
        );
        const emitted = flow ? flow.type : 'none';
        chain.push(`Phase ${phase}: [${skills}] -> emits [${emitted}]`);
      }
    }

    if (excludedDueToModelClass) {
      chain.push(
        '\nNote: Some skills were excluded because they require a larger model or the sub-pro tier.'
      );
    }

    const resultText = chain.join('\n');
    const trackedContent = await this.telemetry.withAnalytics(
      'plan_pipeline',
      undefined,
      undefined,
      undefined,
      'unknown',
      async () => resultText,
      { kind: 'tool_call' }
    );

    return {
      content: [{ type: 'text', text: trackedContent }],
      isError: false,
    };
  }
}
