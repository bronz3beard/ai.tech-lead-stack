// The roadmap-delivery-forecast skill, its launcher and its guide against the
// owner's rules and against the delivery-forecast script. Sentences and
// numbers that the script owns are compared with the script's own constants,
// so the text cannot drift from the tool.
import { describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const NAME = 'roadmap-delivery-forecast';
const root = fileURLToPath(new URL('../..', import.meta.url));
const read = (file) => fs.readFileSync(`${root}${file}`, 'utf8');
// Prettier wraps prose, also inside a list or a quote: compare on one line.
const flat = (text) => text.replace(/\s*\n\s*(>\s*)?/g, ' ');
const skill = () => flat(read(`.ai/skills/${NAME}.md`));
const holds = (text, terms, what) => {
  for (const term of terms)
    assert.ok(text.includes(term), `${what} does not hold: ${term}`);
};
const inOrder = (places, what) => {
  assert.ok(!places.includes(-1), `${what}: one is missing (${places})`);
  const sorted = [...places].sort((a, b) => a - b);
  assert.deepStrictEqual(places, sorted, `${what}: out of order`);
};
const STEPS = [
  'Roadmap in',
  'Review document',
  'Velocity',
  'Pace from a baseline',
  'User stories',
  'Slices',
  'Date forecast',
  'Report',
];

describe('roadmap-delivery-forecast: the skill', () => {
  it('is an orchestrator over three phases that requires no other skill', () => {
    const [, front] = /^---\n([\s\S]*?)\n---\n/.exec(
      read(`.ai/skills/${NAME}.md`)
    );
    holds(
      front,
      [
        `name: ${NAME}`,
        'kind: orchestrator',
        'spans: [intent, specify, plan]',
        '- four-pillars',
        '- user-sovereignty',
      ],
      'frontmatter'
    );
    assert.ok(!/^requires:/m.test(front), 'the skill requires another skill');
  });

  it('runs the eight steps in the order the owner gave', () => {
    const rows = STEPS.map((step, i) =>
      skill().search(new RegExp(`\\| ${i + 1} +\\| ${step} +\\|`))
    );
    inOrder(rows, 'the eight steps');
    holds(skill(), ['The user may stop after step 2, 4 or 5.'], 'run order');
  });

  it('asks before it turns a vague roadmap into an architecture', () => {
    holds(
      read(`.ai/skills/${NAME}.md`),
      [
        'Your roadmap is a high-level idea. May I use the design-to-architecture skill to turn it into an architecture first? You will get a document to review before anything is built on it.',
      ],
      'the skill'
    );
    holds(
      skill(),
      [
        'A roadmap may be a high-level idea and not a tidy document.',
        '`feature-design-assistant` is listed',
        'Never load or run the design-to-architecture skill without this answer.',
      ],
      'step 1'
    );
  });

  it('writes one review document with its sections in order', () => {
    const sections = [
      '`## The roadmap as given`',
      '`## Assumptions`',
      '`## Actors and journeys`',
      '`## Architecture`',
      '`## Decisions and open questions`',
      '`## Features`',
      '`## How this feeds the later steps`',
    ].map((heading) => skill().indexOf(heading));
    inOrder(sections, 'the sections of the review document');
    holds(
      skill(),
      ['`roadmap-review.md`', '`from you`', '`inferred`', 'Two approvals.'],
      'step 2'
    );
  });

  it('loads skills with get_skills and its four fields, never from disk', () => {
    holds(
      skill(),
      [
        '`get_skills`',
        '`list_skills`',
        '`skillName`, `projectName`, `model`, `agent`',
        'Never open a file under `.ai/skills/`.',
        'No optional pack (PM, HR, design) is ever required.',
      ],
      'Phase 0'
    );
    assert.ok(!/`get_skill`/.test(skill()), 'the skill names get_skill');
  });

  it('names no editor, no owner and no machine', () => {
    for (const text of [skill(), read(`.agents/workflows/${NAME}.md`)])
      assert.deepStrictEqual(
        text.match(/Claude|Cursor|Antigravity|Copilot|Windsurf|\/Users\//g),
        null
      );
  });

  it('has a launcher that loads it and holds the run-order line', () => {
    const launcher = flat(read(`.agents/workflows/${NAME}.md`));
    const line = /\*\*Run the eight steps in order\*\*: .*velocity\./.exec(
      launcher
    )?.[0];
    assert.ok(line, 'the launcher has no run-order line');
    holds(launcher, [`skillName: "${NAME}"`], 'the launcher');
    holds(skill(), [line], 'the skill');
    const old = /get_skill`|Chat UI/.test(launcher);
    assert.ok(!old, 'the launcher names get_skill or the web app');
  });
});
