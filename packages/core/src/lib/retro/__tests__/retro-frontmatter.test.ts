/** @jest-environment node */
import * as fs from 'fs';
import * as path from 'path';
import { parseFrontmatter } from '../../skills/safe-matter';

const REPO_ROOT = path.resolve(__dirname, '../../../../../..');
const read = (rel: string) =>
  fs.readFileSync(path.join(REPO_ROOT, rel), 'utf-8');

/** LR1 and LR3 (retro plan §4): every tier, the small class, a human drives it. */
describe('retro skill frontmatter', () => {
  it('targets local, api and subscription, needs only a small model, and a human drives it', () => {
    const { data } = parseFrontmatter(read('.ai/skills/retro.md'));
    expect([...data.targets].sort()).toEqual(['api', 'local', 'subscription']);
    expect(data.minModelClass).toBe('small');
    expect(data.ownership.drive).toBe('human');
  });

  it('the generated skill graph carries the same targets and class', () => {
    const graph = JSON.parse(read('.ai/skills.graph.json'));
    const node = graph.nodes.find((n: { name: string }) => n.name === 'retro');
    expect(node?.minModelClass).toBe('small');
    expect([...node.targets].sort()).toEqual(['api', 'local', 'subscription']);
  });
});
