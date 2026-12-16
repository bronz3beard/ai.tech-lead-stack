/**
 * @jest-environment node
 *
 * Runs the hook guards against the generated `.ai/skills.graph.json` and the
 * real `.ai/hooks`, not a hand-written fixture. The generator writes `name` on
 * each node, never `id`; a fixture with `id` once hid that no guard ever
 * matched a real skill.
 */
import * as fs from 'fs';
import * as path from 'path';
import { HookHandlers } from '../handlers/hooks';
import type { FileSystemService } from '../../lib/skills/fs-service';
import type { KiService } from '../../lib/ki/ki-service';

const REPO_ROOT = path.resolve(__dirname, '../../../../..');
const graph = JSON.parse(
  fs.readFileSync(path.join(REPO_ROOT, '.ai', 'skills.graph.json'), 'utf-8')
);

function hooksWithoutKnowledgeItems(): HookHandlers {
  const fsService = { loadGraph: async () => graph } as unknown as FileSystemService;
  const kiService = { readKnowledgeItem: async () => null } as unknown as KiService;
  return new HookHandlers(fsService, kiService);
}

function refusal(result: { refusalPayload?: { content: { text: string }[] } }) {
  return JSON.parse(result.refusalPayload?.content[0].text ?? '{}');
}

describe('hook guards on the generated skill graph', () => {
  const originalCwd = process.cwd;

  beforeAll(() => {
    process.cwd = () => REPO_ROOT;
  });

  afterAll(() => {
    process.cwd = originalCwd;
  });

  it('generated graph nodes are identified by name', () => {
    const prAutomator = graph.nodes.find(
      (n: { name?: string }) => n.name === 'pr-automator'
    );
    expect(prAutomator).toMatchObject({ phase: 'deploy' });
  });

  it('refuses an AI actor fetching a deploy-phase skill', async () => {
    const result = await hooksWithoutKnowledgeItems().evaluateHooks('get_skill', {
      skillName: 'pr-automator',
      actorType: 'AGENT',
    });

    expect(result.allowed).toBe(false);
    expect(refusal(result)).toMatchObject({ refused: true, escalateTo: 'human' });
  });

  it('refuses a deploy-phase skill to a person until a review is approved', async () => {
    const result = await hooksWithoutKnowledgeItems().evaluateHooks('get_skill', {
      skillName: 'pr-automator',
      actorType: 'USER',
    });

    expect(result.allowed).toBe(false);
    expect(refusal(result)).toMatchObject({ guardId: 'deploy-requires-review' });
  });

  it('allows a deploy-phase skill to a person once a human approved the review', async () => {
    const fsService = { loadGraph: async () => graph } as unknown as FileSystemService;
    const kiService = {
      readKnowledgeItem: async (slug: string) =>
        slug === 'review-report'
          ? { slug, metadata: { approval: { status: 'human-approved' } }, artifacts: [] }
          : null,
    } as unknown as KiService;

    const result = await new HookHandlers(fsService, kiService).evaluateHooks(
      'get_skill',
      { skillName: 'pr-automator', actorType: 'USER' }
    );

    expect(result.allowed).toBe(true);
  });

  // A call without actorType counts as an agent (owner's decision, 2026-12-16),
  // so a person's launcher must declare USER for deploy and scale skills.
  it('refuses a scale-phase skill to a caller that declares no actorType', async () => {
    const result = await hooksWithoutKnowledgeItems().evaluateHooks('get_skill', {
      skillName: 'capacity-planner',
    });

    expect(result.allowed).toBe(false);
    expect(refusal(result)).toMatchObject({ guardId: 'no-ai-approve-deploy' });
  });

  it('allows a scale-phase skill to a caller that declares USER', async () => {
    const result = await hooksWithoutKnowledgeItems().evaluateHooks('get_skill', {
      skillName: 'capacity-planner',
      actorType: 'USER',
    });

    expect(result.allowed).toBe(true);
  });

  it('every requireKiStatus in .ai/hooks is a status a KI can have', () => {
    const statuses = ['draft', 'human-approved', 'rejected'];
    const hooksDir = path.join(REPO_ROOT, '.ai', 'hooks');
    const required = fs
      .readdirSync(hooksDir)
      .filter((file) => file.endsWith('.json'))
      .map((file) => JSON.parse(fs.readFileSync(path.join(hooksDir, file), 'utf-8')))
      .map((guard) => guard.condition?.requireKiStatus)
      .filter(Boolean);

    expect(required.length).toBeGreaterThan(0);
    for (const status of required) expect(statuses).toContain(status);
  });

  it('allows a skill in a phase no guard covers', async () => {
    expect(
      graph.nodes.find((n: { name?: string }) => n.name === 'planning-expert')
    ).toMatchObject({ phase: 'plan' });

    const result = await hooksWithoutKnowledgeItems().evaluateHooks('get_skill', {
      skillName: 'planning-expert',
      actorType: 'AGENT',
    });

    expect(result.allowed).toBe(true);
  });
});
