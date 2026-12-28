import path from 'node:path';

import { readLadderFile } from '../../control-ladder/ladder-file';
import type { Touchpoint } from '../inventory-schema';
import { touchpointClassSchema } from '../inventory-schema';
import { gapText } from '../gap-text';
import { type LadderRungs, requiredFor } from '../required-controls';
import { solutionFor } from '../solutions';
import { touchpoint } from './fixtures/inputs';

// prettier-ignore
const LADDER = path.resolve(__dirname, '../../../../../../.ai/control-ladder.json');
/** Every rung active, also the proposed one. */
const allActive = {
  rungs: [
    'CL-CAPABILITY',
    'CL-TYPE',
    'CL-TEST',
    'CL-GATE',
    'CL-EVAL',
    'CL-JUDGE',
    'CL-HUMAN',
  ].map((id, i) => ({
    id,
    order: i + 1,
    status: 'active' as const,
    deterministic: true,
  })),
};
const tp = (over: Partial<Touchpoint>) =>
  touchpoint({ modelId: null, ...over });

/** Every (class, requirement) pair the rules can produce. */
function producedPairs(ladder: LadderRungs = allActive) {
  const pairs = new Set<string>();
  const localities = ['cloud', 'local'] as const;
  for (const cls of touchpointClassSchema.options)
    for (const blast of [0, 1, 2, 3])
      for (const locality of localities)
        for (const [usesSchema, usesTools] of [
          [false, false],
          [true, false],
          [false, true],
          [true, true],
        ]) {
          const provider = { name: 'ollama', locality, evidence: 'x' } as const;
          const t = tp({ class: cls, blast, provider, usesSchema, usesTools });
          const r = requiredFor({ touchpoint: t, ladder });
          for (const id of [...r.required, ...r.lr7.map((c) => c.id)])
            pairs.add(`${cls} ${id}`);
        }
  return [...pairs].sort();
}

describe('gapText', () => {
  it('has one-line text of at most 200 characters for every produced pair', () => {
    const pairs = producedPairs();
    expect(pairs).toHaveLength(36);
    for (const pair of pairs) {
      const [cls, requirement] = pair.split(' ');
      const text = gapText({
        cls: touchpointClassSchema.parse(cls),
        requirement,
      });
      for (const line of [text.failureMode, text.cheapestControl])
        expect(line).toMatch(/^[^\n]{1,200}$/);
      expect(['S', 'M', 'L']).toContain(text.effort);
    }
  });

  it('says what was looked for, not that harm was seen', () => {
    // prettier-ignore
    const claims = /is used as data|is used without|without any check|are never scored|is cut silently|fails the run|degrades/;
    for (const pair of producedPairs()) {
      const [cls, requirement] = pair.split(' ');
      const { failureMode } = gapText({
        cls: touchpointClassSchema.parse(cls),
        requirement,
      });
      if (requirement !== 'LR7-schema-tools')
        expect(failureMode).toMatch(/^No .* was found.*, so .* may .*\.$/);
      expect(failureMode).not.toMatch(claims);
    }
  });

  it('is also right for a type that accepts an answer without its fields', () => {
    for (const cls of ['text-generation', 'structured-output'] as const)
      expect(gapText({ cls, requirement: 'CL-TYPE' }).failureMode).toMatch(
        /^No check that fails when a field is missing was found /
      );
  });

  it('names no library, helper or CI vendor, so it fits any stack', () => {
    const names =
      /zod|safeParse|truncateToTokens|capJson|experimental_|providerOptions|num_ctx|pull_request/;
    for (const pair of producedPairs()) {
      const [cls, requirement] = pair.split(' ');
      const { cheapestControl } = gapText({
        cls: touchpointClassSchema.parse(cls),
        requirement,
      });
      expect(cheapestControl).not.toMatch(names);
    }
  });

  it('gives the two sentences for an MCP server', () => {
    const failure = (requirement: string) =>
      gapText({ cls: 'mcp-tool-surface', requirement }).failureMode;
    expect(failure('CL-TYPE')).toBe(
      'No schema check of the tool arguments was found in the handlers listed, so a malformed call may reach their code.'
    );
    expect(failure('CL-GATE')).toBe(
      'No pull request step that runs a test reaching this file was found, so a change may merge unchecked.'
    );
  });

  it('gives the title of the solution as the fix, for every kind of file', async () => {
    const pairs = producedPairs(await readLadderFile(LADDER));
    expect(pairs).toHaveLength(29);
    for (const pair of pairs) {
      const [name, requirement] = pair.split(' ');
      const cls = touchpointClassSchema.parse(name);
      const files =
        cls === 'prompt' ? ['.ai/skills/a.md'] : ['src/f.ts', 'src/f.js'];
      for (const file of files) {
        const place = { class: cls, file, line: 1 };
        const solution = solutionFor({ place, requirement });
        expect(solution.files.map((f) => f.code).join()).not.toMatch(
          /^$|no code for this language/
        );
        expect(gapText({ cls, requirement }).cheapestControl).toBe(
          solution.title
        );
      }
    }
  });

  it('keeps a fix of its own for the proposed rung, which has no solution', () => {
    const cls = 'mcp-tool-surface';
    const { cheapestControl, effort } = gapText({
      cls,
      requirement: 'CL-CAPABILITY',
    });
    expect(cheapestControl).toMatch(/allowlist/);
    expect(effort).toBe('M');
  });

  it('covers the other code classes', () => {
    expect(
      gapText({ cls: 'text-generation', requirement: 'CL-JUDGE' })
        .cheapestControl
    ).toMatch(/a person has marked/);
    expect(
      gapText({ cls: 'mcp-tool-surface', requirement: 'CL-CAPABILITY' })
        .failureMode
    ).toMatch(/client/);
  });

  it('gives LR7 text for a model call', () => {
    const text = gapText({ cls: 'text-generation', requirement: 'LR7-retry' });
    expect(text.failureMode).toMatch(/^No check with a retry/);
    expect(text.effort).toBe('S');
  });

  it('gives the two sentences for a missing input limit and a combined call', () => {
    const failure = (requirement: string) =>
      gapText({ cls: 'tool-use', requirement }).failureMode;
    expect(failure('LR7-context-budget')).toBe(
      'No token or byte limit on the input was found in the functions around the call or in a file that imports it, so a small local model may drop part of it.'
    );
    expect(failure('LR7-schema-tools')).toBe(
      'Tools and a structured output were found in one call, so a small model may break one of the two.'
    );
  });

  it('throws for a pair without text', () => {
    expect(() => gapText({ cls: 'prompt', requirement: 'CL-JUDGE' })).toThrow(
      'no gap text for prompt CL-JUDGE'
    );
  });

  it('says for a prompt which names were looked for', () => {
    const text = (requirement: string) =>
      gapText({ cls: 'prompt', requirement });
    expect(text('CL-TYPE').failureMode).toBe(
      'No check script that names this prompt or its folder was found, so a prompt with malformed frontmatter may ship.'
    );
    expect(text('CL-GATE').failureMode).toBe(
      'No pull request step that runs a check of this prompt or its folder was found, so a change may merge unchecked.'
    );
    expect(text('CL-EVAL').failureMode).toBe(
      'No eval script that names this prompt was found, so a change of wording may make its answers worse unseen.'
    );
    // Its folder alone would only give "could not tell".
    expect(text('CL-EVAL').cheapestControl).toBe(
      'Add an eval script whose entry file names this prompt file and checks reference cases'
    );
  });

  it('gives prompt-specific controls', () => {
    expect(
      gapText({ cls: 'prompt', requirement: 'CL-TYPE' }).cheapestControl
    ).toMatch(/prompt files/);
  });
});
