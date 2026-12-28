/** @jest-environment node */
import * as fs from 'fs';
import * as path from 'path';
import { parseFrontmatter } from '../../skills/safe-matter';

const REPO_ROOT = path.resolve(__dirname, '../../../../../..');
const read = (rel: string) =>
  fs.readFileSync(path.join(REPO_ROOT, rel), 'utf-8');

/** LR1 (§8A.2): every tier, the small class, listed in the review phase. */
describe('eval-harness skill frontmatter', () => {
  it('targets local, api and subscription, needs only a small model, phase review', () => {
    const { data } = parseFrontmatter(read('.ai/skills/eval-harness.md'));
    expect([...data.targets].sort()).toEqual(['api', 'local', 'subscription']);
    expect(data.minModelClass).toBe('small');
    expect(data.phase).toBe('review');
  });

  it('the generated skill graph carries the same targets and class', () => {
    const graph = JSON.parse(read('.ai/skills.graph.json'));
    const node = graph.nodes.find(
      (n: { name: string }) => n.name === 'eval-harness'
    );
    expect(node?.minModelClass).toBe('small');
    expect([...node.targets].sort()).toEqual(['api', 'local', 'subscription']);
  });
});

/** Stack-agnostic like the sibling skills: discovery first, no stack claim. */
describe('eval-harness skill and launcher text', () => {
  const skill = read('.ai/skills/eval-harness.md');
  const launcher = read('.agents/workflows/eval-harness.md');

  it('claims no single stack and starts with stack discovery', () => {
    for (const text of [skill, launcher]) {
      const { description } = parseFrontmatter(text).data;
      expect(description).not.toMatch(/JS\/TS/);
      expect(description).toMatch(/any codebase[\s\S]*discovers the stack/);
      expect(description).toMatch(
        /TypeScript and JavaScript[\s\S]*SDK rules[\s\S]*provider hosts/
      );
    }
    // The launcher is generated and holds no steps; the skill does.
    expect(skill).toMatch(/`stack:` line/);
    expect(skill).toContain('Tech-Stack Discovery (MANDATORY)');
    expect(skill).toMatch(/`4`\s+no\s+code\s+file/);
  });

  it('is in plain words: no word of the source outside code marks', () => {
    for (const text of [skill, launcher]) {
      expect(text.replace(/`[^`]*`/g, '')).not.toMatch(
        /touchpoint|\brungs?\b|ladder|blast/i
      );
      expect(text).not.toContain('<touchpointId>');
    }
    // The one who runs it has to explain the report to a newcomer.
    const text = skill.replace(/\s+/g, ' ');
    expect(text).toMatch(
      /An \*\*eval\*\* sends .*A \*\*harness check\*\* is code/
    );
  });

  it('says which places the model step takes, and to skip it when there are none', () => {
    const text = skill.replace(/\s+/g, ' ');
    expect(text).toContain('For each id, one at a time:');
    expect(text).toContain('take every id in `modelChecks`');
    // `merge` exits 2 when there is no pass file, so the step has to end here.
    expect(text).toContain(
      'When `modelChecks` is missing or empty, skip Phase 2'
    );
  });

  it('checks the first entries against the code, and offers their solution', () => {
    const text = skill.replace(/\s+/g, ' ');
    expect(text).not.toContain('Trace review');
    const check = text.slice(
      text.indexOf('## Check before you show'),
      text.indexOf('## Judges')
    );
    expect(check).toContain('first five entries of `top`');
    // The default size keeps every gap; the larger one nearly doubles the text,
    // mostly with controls that are there, which this step does not use.
    expect(check).toContain(
      'eval-harness show <place> [--root <dir>]` and open'
    );
    expect(check).toContain('Never open `graph.json`');
    const offer = text.slice(text.indexOf('## Offer to build'));
    expect(offer).toContain('its `solutions`');
    expect(offer).toContain('This skill never writes');
  });

  it('runs from an npm install, also when ./.ai/rtk-run is missing or old', () => {
    const text = skill.replace(/\s+/g, ' ');
    expect(text).not.toMatch(/cloned stack/);
    expect(text).toContain(
      '`npx -y tech-lead-stack@latest tool eval-harness …`'
    );
    // An old ./.ai/rtk-run refuses the tool with this message; only init
    // writes a new one, so the user must be told.
    const refusal = 'not in the npm package';
    expect(read('packages/core/src/install/rtk-run.mjs')).toContain(refusal);
    expect(text).toContain(`"${refusal}"`);
    expect(text).toContain('`npx -y tech-lead-stack@latest init`');
  });
});
