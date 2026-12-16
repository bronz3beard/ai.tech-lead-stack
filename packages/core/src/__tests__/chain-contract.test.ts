import fs from 'fs';
import path from 'path';
import matter from 'gray-matter';

/**
 * Text contract of the story-to-test chain. Every chain skill injects the
 * `chain-contract` policy, and the policy carries the test-first rule.
 * Case titles start with `<skill-name>:` so `-t "<skill-name>:"` runs one skill.
 */
const REPO_ROOT = path.join(__dirname, '../../../..');
const POLICY = 'chain-contract';
const POLICY_FILE = path.join(REPO_ROOT, '.ai', 'policies', `${POLICY}.md`);
const CYCLE = 'Red → Green → Refactor → Verify → Commit';
/** The ceiling for the finished policy, so no later batch has to move it. */
const POLICY_MAX_CHARS = 2600;

const PLANNERS = ['planning-expert', 'planning-expert-quick'];
const LOOPS = [
  'reflexion-loop',
  'reflexion-loop-sub-max',
  'reflexion-loop-sub-pro',
  'reflexion-loop-local',
];
const BUILDERS = [
  'dev-team-orchestrator',
  'dev-team-sub-max',
  'dev-team-sub-pro',
  'dev-team-local',
  'regression-bug-fix',
];

/** Prettier wraps prose (also inside blockquotes), so match on one line. */
function flat(text: string): string {
  return text.replace(/\s*\n\s*(>\s*)?/g, ' ');
}

function readSkill(name: string): { policies: unknown; body: string } {
  const file = path.join(REPO_ROOT, '.ai', 'skills', `${name}.md`);
  const parsed = matter(fs.readFileSync(file, 'utf-8'));
  return { policies: parsed.data.policies, body: flat(parsed.content) };
}

describe('chain contract', () => {
  describe.each([...PLANNERS, ...LOOPS, ...BUILDERS])('%s:', (name) => {
    it('injects chain-contract', () => {
      expect(readSkill(name).policies).toContain(POLICY);
    });
  });

  describe.each(PLANNERS)('%s:', (name) => {
    it('plans in the test-first cycle', () => {
      const { body } = readSkill(name);
      expect(body).toContain(CYCLE);
      expect(body).not.toContain('Implement → Test');
    });
  });

  describe.each(LOOPS)('%s:', (name) => {
    it('tells the critic to fail a plan that is not test-first', () => {
      const { body } = readSkill(name);
      expect(body).toMatch(/expected failure/i);
      expect(body).toMatch(/weaken/i);
    });
  });

  describe.each(BUILDERS)('%s:', (name) => {
    it('builds Red → Green', () => {
      expect(readSkill(name).body).toContain('Red → Green');
    });
  });

  describe('policy:', () => {
    const raw = () => fs.readFileSync(POLICY_FILE, 'utf-8');

    it('exists and stays small', () => {
      expect(fs.existsSync(POLICY_FILE)).toBe(true);
      expect(raw().length).toBeLessThanOrEqual(POLICY_MAX_CHARS);
    });

    it('carries the test-first rule and the guard', () => {
      const text = flat(raw());
      expect(text).toContain('Expected failure:');
      expect(text).toContain(CYCLE.split(' → Verify')[0]);
      for (const word of ['delete', 'skip', 'weaken']) {
        expect(text).toContain(word);
      }
    });
  });

  describe('docs:', () => {
    it('methodology names the contract, the cycle and the guard', () => {
      const file = path.join(REPO_ROOT, 'docs', 'methodology.md');
      const text = flat(fs.readFileSync(file, 'utf-8'));
      expect(text).toContain(POLICY);
      expect(text).toContain('Red → Green → Refactor');
      for (const word of ['delete', 'skip', 'weaken']) {
        expect(text).toContain(word);
      }
    });
  });
});
