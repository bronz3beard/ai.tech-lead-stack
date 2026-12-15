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
