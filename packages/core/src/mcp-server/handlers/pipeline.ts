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
  // withoutNulls treats null as omitted. With LOCAL_MODEL_CLASS set, omitted,
  // null and [] all default to local; an explicit non-empty array is an
  // explicit selection. Without that setting, an omitted/empty value disables
  // target filtering.
  targets: z.array(z.string()).optional(),
  domain: z.string().optional(),
});

// ADR 0002 defines all nine phases. `phase` is direct pipeline membership;
// `spans` describes an orchestrator's coverage and does not duplicate it into
// every phase it spans.
const phases = [
  'intent',
  'specify',
  'plan',
  'build',
  'maintain',
  'review',
  'scale',
  'deploy',
  'polish',
] as const;

type PipelineNode = {
  name: string;
  phase?: string;
  spans?: string[];
  kind?: string;
  domain?: string;
  targets?: string[];
  minModelClass?: string;
};

function matchesTargets(
  node: PipelineNode,
  requested: string[] | undefined,
  localModel: boolean
): boolean {
  // An omitted, null or empty targets argument means "local" for a configured
  // local model. This keeps API/subscription-only skills out of local plans;
  // an explicit array remains an explicit selection.
  const effective =
    localModel && (!requested || requested.length === 0)
      ? ['local']
      : requested;
  if (!effective || effective.length === 0) return true;
  // A node with no targets is not implicitly available everywhere. Skills in
  // the generated registry always declare targets; this guard keeps older or
  // hand-written graphs from bypassing an explicit filter.
  return Boolean(
    node.targets?.length &&
    effective.some((target) => node.targets?.includes(target))
  );
}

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
        graph.nodes.map((node: PipelineNode) => node.name)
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

    const chain: string[] = [];

    let excludedDueToModelClass = false;
    for (const phase of phases) {
      const candidates = (graph.nodes as PipelineNode[]).filter((node) => {
        if (node.phase !== phase) return false;
        if (domain && node.domain && node.domain !== domain) return false;
        if (!matchesTargets(node, targets, Boolean(localClass))) return false;
        const floor = classOverrides.get(node.name) ?? node.minModelClass;
        if (!fitsLocalClass(floor, localClass)) {
          excludedDueToModelClass = true;
          return false;
        }
        return true;
      });

      if (candidates.length > 0) {
        const skills = candidates.map((candidate) => candidate.name).join(', ');
        const flow = graph.artifactFlow?.find(
          (artifact: { emittedBy?: string[] }) =>
            artifact.emittedBy?.includes(phase)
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
