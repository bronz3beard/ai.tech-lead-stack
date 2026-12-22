import fs from 'fs';
import path from 'path';

/**
 * The typed chain in the generated graph: story (spec) → slice-set → plan →
 * diff. Reads `.ai/skills.graph.json`, so run `pnpm run generate:registry`
 * after a frontmatter change. Case titles start with `<skill-name>:`.
 */
const REPO_ROOT = path.join(__dirname, '../../../..');

interface GraphNode {
  name: string;
  consumes?: string[];
  emits?: string[];
}
interface Graph {
  nodes: GraphNode[];
  edges: { from: string; to: string; type: string }[];
  artifactFlow: { type: string; emittedBy: string[]; consumedBy: string[] }[];
}

const graph: Graph = JSON.parse(
  fs.readFileSync(path.join(REPO_ROOT, '.ai', 'skills.graph.json'), 'utf-8')
);

const SLICER = 'vertical-slice-decomposer';
const PLANNERS = ['planning-expert', 'planning-expert-quick'];
const LOOPS = [
  'reflexion-loop',
  'reflexion-loop-sub-max',
  'reflexion-loop-sub-pro',
  'reflexion-loop-local',
];
const BUILDERS = [
  'regression-bug-fix',
  'dev-team-orchestrator',
  'dev-team-sub-max',
  'dev-team-sub-pro',
  'dev-team-local',
];
// The four audits do the review that `verification-auditor` (removed) did.
const AUDITS = [
  'code-review-checklist',
  'clean-code',
  'security-audit',
  'accessibility-auditor',
];
const AUDIT_CHAINS = ['feature-orchestrator', 'dev-team-orchestrator'];
const skillFile = (name: string) =>
  path.join(REPO_ROOT, '.ai', 'skills', `${name}.md`);

function node(name: string): GraphNode {
  const found = graph.nodes.find((n) => n.name === name);
  if (!found) throw new Error(`No node "${name}" in the generated graph`);
  return found;
}

function flow(type: string) {
  const found = graph.artifactFlow.find((f) => f.type === type);
  return found && { emittedBy: found.emittedBy, consumedBy: found.consumedBy };
}

const FORECAST = 'roadmap-delivery-forecast';
const XL_OFFER =
  `**Roadmap offer (XL only):** when the task names a roadmap or several ` +
  `features, offer \`${FORECAST}\` before planning, when \`list_skills\` ` +
  `shows it. It is an offer, never a requirement: carry on when the user ` +
  `declines or the skill is not listed.`;

describe('chain graph', () => {
  it('solutioning-facilitator: emits the story as a spec', () => {
    expect(node('solutioning-facilitator').emits).toEqual(['spec']);
  });

  it(`${SLICER}: consumes a spec and emits exactly a slice-set`, () => {
    expect(node(SLICER).consumes).toEqual(['spec']);
    expect(node(SLICER).emits).toEqual(['slice-set']);
  });

  describe.each([...PLANNERS, ...LOOPS])('%s:', (name) => {
    it('consumes a spec or a slice-set and emits a plan', () => {
      expect(node(name).consumes).toEqual(['spec', 'slice-set']);
      expect(node(name).emits).toEqual(['plan']);
    });
  });

  describe.each(LOOPS)('%s:', (name) => {
    it('does not suggest the slicer', () => {
      const targets = graph.edges
        .filter((e) => e.from === name && e.type === 'suggests')
        .map((e) => e.to);
      expect(targets).not.toContain(SLICER);
    });
  });

  describe.each(['dev-team-orchestrator', 'dev-team-sub-max'])(
    '%s:',
    (name) => {
      it('offers the roadmap forecast at XL, and never requires it', () => {
        const to = (type: string) =>
          graph.edges
            .filter((e) => e.from === name && e.type === type)
            .map((e) => e.to);
        expect(to('suggests')).toContain(FORECAST);
        expect(to('requires')).not.toContain(FORECAST);
        const text = fs.readFileSync(skillFile(name), 'utf-8');
        expect(text.replace(/\s+/g, ' ')).toContain(XL_OFFER);
      });
    }
  );

  describe.each(BUILDERS)('%s:', (name) => {
    it('consumes a plan and emits a diff', () => {
      expect(node(name).consumes).toEqual(['plan']);
      expect(node(name).emits).toEqual(['diff']);
    });
  });

  describe.each(AUDIT_CHAINS)('%s:', (name) => {
    it('chains the four audits, and only skills that exist', () => {
      const chained = graph.edges
        .filter((e) => e.from === name)
        .map((e) => e.to);
      const unknown = chained
        .filter((to) => !fs.existsSync(skillFile(to)))
        .map((to) => `chain-graph: ${name} chains unknown skill ${to}`);
      expect(unknown).toEqual([]);
      expect(chained).toEqual(expect.arrayContaining(AUDITS));
      const text = fs.readFileSync(skillFile(name), 'utf-8');
      for (const audit of AUDITS) expect(text).toContain(`\`${audit}\``);
    });
  });

  it('the audits keep the performance checks of verification-auditor', () => {
    const audits = AUDITS.map((a) => fs.readFileSync(skillFile(a), 'utf-8'));
    for (const check of [
      'Optimized loops',
      'Zero unnecessary overhead',
      'N+1 queries',
      'memory leaks',
      'inefficient data transformations',
    ])
      expect(audits.join('\n')).toContain(check);
  });

  it('dev-team-orchestrator: only qa runs accessibility-auditor', () => {
    const text = fs.readFileSync(skillFile('dev-team-orchestrator'), 'utf-8');
    const reviewer = text.match(/- \*\*reviewer:\*\*[\s\S]*?(?=\n- \*\*qa:)/);
    expect(reviewer?.[0]).toContain('`security-audit`');
    expect(reviewer?.[0]).not.toContain('accessibility-auditor');
  });

  describe('artifact flow:', () => {
    it('a slice-set is emitted and consumed in the plan phase', () => {
      expect(flow('slice-set')).toEqual({
        emittedBy: ['plan'],
        consumedBy: ['plan'],
      });
    });

    it('plan and diff flow through the same phases as before', () => {
      expect(flow('plan')).toEqual({
        emittedBy: ['plan'],
        consumedBy: ['build', 'maintain'],
      });
      expect(flow('diff')).toEqual({
        emittedBy: ['build'],
        consumedBy: ['maintain', 'review'],
      });
    });
  });
});
