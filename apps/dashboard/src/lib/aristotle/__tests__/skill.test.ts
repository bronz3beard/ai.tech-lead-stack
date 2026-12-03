import { readFileSync } from 'fs';
import { resolve } from 'path';
import { canAccessWorkflow } from '@/lib/workflow-roles';
import {
  ARISTOTLE_SKILL_NAME,
  loadAristotleSkill,
  WEB_SURFACE_NOTE,
} from '../skill';

const REPO_ROOT = resolve(__dirname, '../../../../../..');

const readJson = (relPath: string): unknown =>
  JSON.parse(readFileSync(resolve(REPO_ROOT, relPath), 'utf-8'));

interface SurfaceEntry {
  name: string;
  skill: string;
  mcpCallable: boolean;
  ideEligible: boolean;
}

interface GraphNode {
  name: string;
  targets: string[];
}

describe('loadAristotleSkill', () => {
  it('returns the shared skill body without its frontmatter', async () => {
    const prompt = await loadAristotleSkill();

    expect(prompt.startsWith('# Aristotle Maieutic Engine')).toBe(true);
    expect(prompt).toContain('The Maieutic Contract');
    expect(prompt).not.toContain('minModelClass');
  });

  it('ends with the note that the web page has no tools', async () => {
    const prompt = await loadAristotleSkill();

    expect(prompt.endsWith(WEB_SURFACE_NOTE)).toBe(true);
    expect(WEB_SURFACE_NOTE).toContain('no tools');
  });
});

describe('Aristotle is offered wherever other skills are', () => {
  it('has an editor launcher that the MCP server can serve', () => {
    const { entries } = readJson('.ai/agent-surfaces.json') as {
      entries: SurfaceEntry[];
    };

    const launcher = entries.find((entry) => entry.name === 'aristotle');

    expect(launcher).toMatchObject({
      skill: ARISTOTLE_SKILL_NAME,
      mcpCallable: true,
      ideEligible: true,
    });
  });

  it('is available to local models, subscriptions and API keys', () => {
    const { nodes } = readJson('.ai/skills.graph.json') as {
      nodes: GraphNode[];
    };

    const node = nodes.find((n) => n.name === ARISTOTLE_SKILL_NAME);

    expect(node?.targets).toEqual(
      expect.arrayContaining(['local', 'subscription', 'api'])
    );
  });

  it.each(['DEVELOPER', 'PM', 'DESIGNER', 'QA'])(
    'is a slash command in Agent Chat for a %s',
    (role) => {
      expect(canAccessWorkflow(role, 'aristotle')).toBe(true);
    }
  );
});
