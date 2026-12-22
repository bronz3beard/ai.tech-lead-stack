// Counts written in the docs must match what the repository holds: a new
// skill or workflow otherwise leaves them wrong, and nothing else notices.
import { describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const number = (text, pattern) => Number(pattern.exec(text)?.[1]);

describe('counts in the docs', () => {
  it('docs/workflows.md names every workflow and counts them', () => {
    const page = read('docs/workflows.md');
    const files = ['workflows', 'pm-workflows', 'hr-workflows'].flatMap((dir) =>
      fs
        .readdirSync(path.join(root, '.agents', dir))
        .filter((file) => file.endsWith('.md'))
    );
    const rows = page.match(/^\| \*\*[^*]+\*\* +\|/gm) ?? [];
    assert.strictEqual(number(page, /There are (\d+) workflows/), files.length);
    assert.strictEqual(rows.length, files.length);
  });

  it('docs/local-model-fit.md counts the floors of the skill graph', () => {
    const page = read('docs/local-model-fit.md');
    const { nodes } = JSON.parse(read('.ai/skills.graph.json'));
    const of = (floor) => nodes.filter((n) => n.minModelClass === floor);
    const small = of('small').length;
    assert.deepStrictEqual(
      [
        number(page, /Among the (\d+) skills in the graph/),
        number(page, /in the graph, the\s+(\d+) `small` skills/),
        number(page, /which lists the (\d+) skills in/),
        number(page, /\*\*(\d+) `small`/),
        number(page, /\*\*\d+ `small`, (\d+) `mid`/),
        number(page, /`mid` and (\d+) `large`\*\*/),
        number(page, /Which skills +\| The (\d+) skills/),
      ],
      [
        ...[nodes.length, small, nodes.length, small],
        ...[of('mid').length, of('large').length, nodes.length],
      ]
    );
    // The `mid` table: every `mid` skill, with the cost its frontmatter says.
    const table = page.split('### `mid`')[1].split('\n\n')[1];
    const listed = [...table.matchAll(/^\| `([^`]+)` +\| (~\d+) /gm)];
    assert.deepStrictEqual(
      listed.map(([, name, cost]) => `${name} ${cost}`).sort(),
      of('mid')
        .map((n) => `${n.name} ${n.cost.split(' ')[0]}`)
        .sort()
    );
  });
});
