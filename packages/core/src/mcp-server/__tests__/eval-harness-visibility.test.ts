/** @jest-environment node */
import * as fs from 'fs';
import * as path from 'path';
import { PipelineHandlers } from '../handlers/pipeline';
import type { FileSystemService } from '../../lib/skills/fs-service';
import type { Telemetry } from '../telemetry';

const REPO_ROOT = path.resolve(__dirname, '../../../../..');
const GRAPH = path.join(REPO_ROOT, '.ai/skills.graph.json');

/** LR1 (§8A.3 item 1): plan_pipeline on a small local model lists
 * eval-harness in the review phase, from the real generated graph. */
async function reviewLine(
  edit: (node: Record<string, unknown>) => void,
  args: Record<string, unknown> = {}
) {
  const graph = JSON.parse(fs.readFileSync(GRAPH, 'utf8'));
  edit(graph.nodes.find((n: { name: string }) => n.name === 'eval-harness'));
  const fsService = { loadGraph: async () => graph };
  const telemetry = {
    withAnalytics: async (...a: unknown[]) => (a[5] as () => Promise<string>)(),
  };
  const handlers = new PipelineHandlers(
    fsService as unknown as FileSystemService,
    telemetry as unknown as Telemetry
  );
  const r = await handlers.handlePlanPipeline({ intent: 'x', ...args });
  return r.content[0].text
    .split('\n')
    .find((l) => l.startsWith('Phase review:'));
}

describe('eval-harness in plan_pipeline on a small local model', () => {
  const saved = process.env.LOCAL_MODEL_CLASS;
  beforeEach(() => {
    process.env.LOCAL_MODEL_CLASS = 'small';
  });
  afterEach(() => {
    if (saved === undefined) delete process.env.LOCAL_MODEL_CLASS;
    else process.env.LOCAL_MODEL_CLASS = saved;
  });

  it('is listed in the review phase', async () => {
    expect(await reviewLine(() => undefined)).toMatch(/\beval-harness\b/);
  });

  it('is absent when its minModelClass is mid', async () => {
    const line = await reviewLine((n) => (n.minModelClass = 'mid'));
    expect(line ?? '').not.toMatch(/\beval-harness\b/);
  });

  it('is absent for targets [local] when its targets lack local', async () => {
    const line = await reviewLine((n) => (n.targets = ['api']), {
      targets: ['local'],
    });
    expect(line ?? '').not.toMatch(/\beval-harness\b/);
  });
});
