import fs from 'fs';
import path from 'path';
import matter from 'gray-matter';
import os from 'os';
import { execFileSync } from 'child_process';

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
/** A core skill holds the text its tiers share; each tier loads it first. */
const CORES: Record<string, string[]> = {
  /** dev-team-local keeps its one shared section inline, to stay small. */
  'dev-team-core': [
    'dev-team-orchestrator',
    'dev-team-sub-max',
    'dev-team-sub-pro',
  ],
  /** The byo and local loops share none of this text, so they do not load it. */
  'reflexion-loop-core': ['reflexion-loop-sub-max', 'reflexion-loop-sub-pro'],
};

const SLICER = 'vertical-slice-decomposer';
const FACILITATOR = 'solutioning-facilitator';
/** The story template skill and the tool that checks a story against it. */
const STORY_TEMPLATE = 'user-story-template';
const STORY_CHECK = 'check-story';
const PM_STORY_SKILLS = ['pm-story-augmenter', 'pm-task-specifier'];
/** The one warning for given content that lacks a template section. */
const MISSING_SECTION_WARNING =
  'Warning: the input has no `<section>` section, which the story template requires. Review this output before you rely on it.';
const SKILL_FOLDERS = ['skills', 'pm-skills', 'hr-skills'];
/** The file that holds the discovery records, beside the plan. */
const DISCOVERIES = 'discoveries.md';
const RECORD_FIELDS = [
  '## D1',
  'Slice and task',
  'Observation',
  'Evidence',
  'Impact',
  'Decision',
  'Status',
  'Approver',
  'Follow-ups',
];
const IMPACTS = [
  'technical-only',
  'acceptance criteria',
  'scope',
  'tests',
  'slice boundary',
  'business rule',
];
const STATUSES = ['proposed', 'accepted', 'superseded'];
const TRACKER = /clickup/i;
/** The slicer's old description; other workflows may still name a tracker. */
const TRACKER_READY = /clickup-ready/i;
const LOOP_WORKFLOWS = LOOPS.filter((name) => name !== 'reflexion-loop-local');
/** The headings `validatePlanContract` requires, in order. */
const PLAN_HEADINGS = [
  '## Phase 0 - Stack Diagnosis',
  '## Architecture',
  '## Atomic Task List',
  '## Risks & Verification',
];
/** What a slice-set gives a planner beyond the behaviour and the criteria. */
const CARRIED = [
  'technical prompt',
  'covers',
  'evidence',
  'grounding gaps',
  'contract points',
  'acceptance tests',
];

/** Prettier wraps prose (also inside blockquotes), so match on one line. */
function flat(text: string): string {
  return text.replace(/\s*\n\s*(>\s*)?/g, ' ');
}

/** A tier skill's rules include the core it loads first. */
function readSkill(name: string): { policies: unknown; body: string } {
  const file = path.join(REPO_ROOT, '.ai', 'skills', `${name}.md`);
  const parsed = matter(fs.readFileSync(file, 'utf-8'));
  const core = Object.keys(CORES).find((c) => CORES[c].includes(name));
  const coreText = core
    ? matter(
        fs.readFileSync(
          path.join(REPO_ROOT, '.ai', 'skills', `${core}.md`),
          'utf-8'
        )
      ).content
    : '';
  return {
    policies: parsed.data.policies,
    body: flat(`${parsed.content}\n${coreText}`),
  };
}

/** A skill's paragraphs after its title, each on one line. */
function paragraphs(name: string): string[] {
  const file = path.join(REPO_ROOT, '.ai', 'skills', `${name}.md`);
  const content: string = matter(fs.readFileSync(file, 'utf-8')).content;
  const afterTitle = content.split(/^# .*$/m)[1] ?? '';
  return afterTitle
    .split(/\n\s*\n/)
    .map((p) => flat(p).trim())
    .filter(Boolean);
}

/** A whole file on one line: a skill with its frontmatter, or a workflow. */
function readFlat(...segments: string[]): string {
  return flat(fs.readFileSync(path.join(REPO_ROOT, ...segments), 'utf-8'));
}

function readWorkflow(name: string): string {
  return readFlat('.agents', 'workflows', `${name}.md`);
}

describe('chain contract', () => {
  describe.each([...PLANNERS, ...LOOPS, ...BUILDERS])('%s:', (name) => {
    it('injects chain-contract', () => {
      expect(readSkill(name).policies).toContain(POLICY);
    });
  });

  describe.each(Object.entries(CORES))('%s:', (core, tiers) => {
    it('is an internal policy, never run on its own', () => {
      const file = path.join(REPO_ROOT, '.ai', 'skills', `${core}.md`);
      expect(matter(fs.readFileSync(file, 'utf-8')).data).toMatchObject({
        kind: 'policy',
        surface: 'internal',
        internal: true,
      });
    });

    it('is loaded first by each tier', () => {
      const late = tiers.filter(
        (tier) =>
          !paragraphs(tier)[0]?.includes(`load \`${core}\` with \`get_skills\``)
      );
      expect(late.map((tier) => `${tier} does not load ${core} first`)).toEqual(
        []
      );
    });

    it.each(tiers)('%s keeps none of its text', (tier) => {
      const shared = paragraphs(core).filter(
        (p) => !p.startsWith('#') && !p.startsWith('Tiers:')
      );
      expect(paragraphs(tier).filter((p) => shared.includes(p))).toEqual([]);
    });

    // A verbatim move adds no words: the tiers kept their own lead-ins.
    it('opens the end states with the moved text, no lead-in of its own', () => {
      const all = paragraphs(core);
      const at = all.findIndex((p) =>
        p.startsWith('## Three Mandatory End-State Disclosures')
      );
      const next = all.slice(at + 1).find((p) => !p.startsWith('Tiers:'));
      expect(next).toMatch(/^(- \*\*STATE 1|The FIRST line)/);
    });
  });

  describe('dev-team-local:', () => {
    /** One `## ` section of a skill, heading included. */
    const section = (name: string, heading: string) =>
      paragraphs(name)
        .join('\n\n')
        .split(/(?=^## )/m)
        .find((s) => s.startsWith(`## ${heading}`))
        ?.trim();

    it('keeps the Code Modification Convention word for word as in dev-team-core', () => {
      const own = section('dev-team-local', 'Code Modification Convention');
      expect(own).toBeDefined();
      expect(own).toBe(
        section('dev-team-core', 'Code Modification Convention')
      );
    });

    it('does not load dev-team-core', () => {
      expect(paragraphs('dev-team-local')[0]).not.toContain('dev-team-core');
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

  describe.each(PLANNERS)('%s:', (name) => {
    it('names the discoveries file and cites a record for an amendment', () => {
      const { body } = readSkill(name);
      expect(body).toContain(`\`${DISCOVERIES}\``);
      expect(body).toMatch(/cites? (its|the record's) id/i);
    });
  });

  describe('facilitator:', () => {
    const skill = () => readFlat('.ai', 'skills', `${FACILITATOR}.md`);

    it('amends the story for a business-rule discovery the PM decided', () => {
      expect(skill()).toMatch(/business-rule discovery/i);
      expect(skill()).toMatch(/decided by the PM/i);
    });

    it('names no tracker', () => {
      expect(skill()).not.toMatch(TRACKER);
    });

    it('emits the story from the template, checked, for the slicer', () => {
      for (const term of [STORY_TEMPLATE, STORY_CHECK, SLICER]) {
        expect(readSkill(FACILITATOR).body).toContain(`\`${term}\``);
      }
      expect(skill()).toContain('story not checked');
    });
  });

  describe.each(PM_STORY_SKILLS)('%s:', (name) => {
    it('sends a story meant for slicing through the facilitator', () => {
      const file = path.join(REPO_ROOT, '.ai', 'pm-skills', `${name}.md`);
      const parsed = matter(fs.readFileSync(file, 'utf-8'));
      expect(parsed.data.suggests).toContain(FACILITATOR);
      expect(flat(parsed.content)).toContain(`\`${STORY_TEMPLATE}\``);
    });
  });

  describe('pm-story-augmenter:', () => {
    const file = path.join(REPO_ROOT, '.ai/pm-skills/pm-story-augmenter.md');
    const body = () => flat(matter(fs.readFileSync(file, 'utf-8')).content);

    it('writes the story in the template, with what the slicer checks', () => {
      for (const term of [
        `\`${STORY_TEMPLATE}\``,
        '`get_skills`',
        '`## Business rules`',
        '`Example`',
        '`## Open questions`',
        '`## Acceptance criteria`',
        '`AC<n>`',
        '`## Dependencies`',
        '`## Technical notes`',
        '`## Design states`',
        'every other heading',
      ]) {
        expect(body()).toContain(term);
      }
    });

    it('checks the story, and warns about a missing section', () => {
      expect(body()).toContain(`\`${STORY_CHECK}\``);
      expect(body()).toContain('story not checked by the script');
      expect(body()).toMatch(
        /missing-section warning of `user-story-template`/
      );
    });

    it('names only headings of the story template', () => {
      const template = fs.readFileSync(
        path.join(REPO_ROOT, '.ai', 'skills', `${STORY_TEMPLATE}.md`),
        'utf-8'
      );
      const block = template.split('## Story template')[1].split('```')[1];
      const headings = block.match(/^## .+$/gm) ?? [];
      const named = body().match(/`## [^`]+`/g) ?? [];
      expect(named.length).toBeGreaterThan(0);
      for (const name of named) expect(headings).toContain(name.slice(1, -1));
    });

    it('hands a checked story to the slicer, an open question to the facilitator', () => {
      expect(body()).toMatch(
        /passes the check goes to `vertical-slice-decomposer`/
      );
      expect(body()).toMatch(/open question goes to `solutioning-facilitator`/);
    });
  });

  describe('pm-task-specifier:', () => {
    it('says which story sections its spec feeds', () => {
      const text = readFlat('.ai', 'pm-skills', 'pm-task-specifier.md');
      expect(text).toContain('`## Technical notes`');
      expect(text).toContain('`## Dependencies`');
    });
  });

  describe('story template:', () => {
    it('defines the missing-section warning, and no other skill repeats it', () => {
      const holders = SKILL_FOLDERS.flatMap((folder) =>
        fs
          .readdirSync(path.join(REPO_ROOT, '.ai', folder))
          .filter((file) =>
            readFlat('.ai', folder, file).includes(MISSING_SECTION_WARNING)
          )
          .map((file) => `${folder}/${file}`)
      );
      expect(holders).toEqual([`skills/${STORY_TEMPLATE}.md`]);
    });

    it('says the warning names a section by its heading', () => {
      expect(readFlat('.ai', 'skills', `${STORY_TEMPLATE}.md`)).toContain(
        "with the section's heading as the template writes it, for example `## Business rules`, in place of `<section>`"
      );
    });
  });

  describe('slicer:', () => {
    const skill = () => readFlat('.ai', 'skills', `${SLICER}.md`);

    it('prints the missing-section warning of the story template', () => {
      expect(readSkill(SLICER).body).toMatch(
        /missing-section warning of `user-story-template`/
      );
    });

    it('amends a slice for an accepted discovery record', () => {
      expect(skill()).toMatch(/accepted discovery record/i);
      expect(skill()).toMatch(/cites? (its|the record's) id/i);
    });

    it('checks the story against the template before it slices', () => {
      for (const term of [STORY_TEMPLATE, STORY_CHECK, FACILITATOR]) {
        expect(readSkill(SLICER).body).toContain(`\`${term}\``);
      }
      expect(skill()).toMatch(/accuracy warning/i);
    });

    it('names no tracker in its skill or its workflow', () => {
      expect(skill()).not.toMatch(TRACKER);
      expect(readWorkflow('vertical-slice')).not.toMatch(TRACKER);
    });

    it('delivers one slice-set, rendered from the template and checked', () => {
      for (const term of ['vertical-slice-template', 'check-slice'])
        expect(skill()).toContain(term);
      expect(skill()).toContain('slice-set not checked');
    });

    it('hands off to the planners', () => {
      for (const planner of PLANNERS) {
        expect(readSkill(SLICER).body).toContain(`\`${planner}\``);
      }
      expect(readSkill(SLICER).body).not.toContain('`clean-code` or');
    });
  });

  describe.each(PLANNERS)('%s:', (name) => {
    it('delivers the four plan-contract headings', () => {
      for (const heading of PLAN_HEADINGS) {
        expect(readSkill(name).body).toContain(heading);
      }
    });

    it('carries the slice-set fields forward', () => {
      const body = readSkill(name).body.toLowerCase();
      for (const field of CARRIED) expect(body).toContain(field);
    });
  });

  describe.each(LOOPS)('%s:', (name) => {
    it('hands plan.md forward to the build step, never to the slicer', () => {
      const { body } = readSkill(name);
      expect(body).toContain('plan.md');
      expect(body).toMatch(/build step/i);
      expect(body).not.toContain(SLICER);
    });
  });

  describe.each(LOOP_WORKFLOWS)('%s:', (name) => {
    it('skill tells the critic to check what the plan carries forward', () => {
      expect(readSkill(name).body).toMatch(/carr(y|ies|ied) forward/i);
    });

    // The launcher is generated and holds no steps; its skill hands off.
    it('skill hands plan.md forward to the build step', () => {
      expect(readSkill(name).body).toMatch(
        /hand `[^`]*plan\.md` forward to the build step/
      );
      expect(readWorkflow(name)).not.toContain(SLICER);
    });
  });

  describe('adapter:', () => {
    it('the tracker note names the command and the confirmation rule', () => {
      const text = readFlat('docs', 'adapters', 'clickup.md');
      expect(text).toContain('check-slice.mjs --json');
      expect(text).toContain('scripts/slice-to-clickup.ts');
      expect(text).toMatch(/connector/i);
      expect(text).toMatch(/explicit(ly)? confirm/i);
    });
  });

  describe('policy:', () => {
    const raw = () => fs.readFileSync(POLICY_FILE, 'utf-8');

    it('exists and stays small', () => {
      expect(fs.existsSync(POLICY_FILE)).toBe(true);
      expect(raw().length).toBeLessThanOrEqual(POLICY_MAX_CHARS);
    });

    it('defines the discovery record, its triage, flow back, lock and guard', () => {
      const text = flat(raw());
      for (const term of [
        ...RECORD_FIELDS,
        ...IMPACTS,
        ...STATUSES,
        DISCOVERIES,
        'check-discoveries',
        '--record',
        '--guard',
        'Knowledge Item',
      ]) {
        expect(text).toContain(term);
      }
      expect(text).toMatch(
        /technical-only: record, amend the plan,? continue/i
      );
      expect(text).toMatch(/PM/);
    });

    it('its example record passes the discoveries check', () => {
      const lines = raw()
        .split('\n')
        .map((line) => line.replace(/^>\s{0,4}/, ''));
      const example = /```text\n([\s\S]*?)```/.exec(lines.join('\n'))?.[1];
      expect(example).toBeDefined();
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'policy-record-'));
      try {
        const file = path.join(dir, DISCOVERIES);
        fs.writeFileSync(file, example ?? '');
        const script = path.join(REPO_ROOT, 'scripts', 'check-discoveries.mjs');
        const out = execFileSync('node', [script, file], { encoding: 'utf-8' });
        expect(out).toMatch(/^PASS: 1 records/);
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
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
    it('workflows page draws the chain: story, slice-set, plan, build', () => {
      const file = path.join(REPO_ROOT, 'docs', 'workflows.md');
      const page = fs.readFileSync(file, 'utf-8');
      const diagram = /```mermaid\n([\s\S]*?)```/.exec(page)?.[1] ?? '';
      for (const term of ['story', 'slice-set', 'plan', 'build']) {
        expect(diagram).toContain(term);
      }
      expect(page).not.toMatch(TRACKER_READY);
    });

    it('workflows page draws the discovery loop back to the plan', () => {
      const page = readFlat('docs', 'workflows.md');
      const diagram = /```mermaid(.*?)```/.exec(page)?.[1] ?? '';
      expect(diagram).toContain(DISCOVERIES);
    });

    it('methodology calls the file the record and a Knowledge Item optional', () => {
      const text = readFlat('docs', 'methodology.md');
      expect(text).toContain(DISCOVERIES);
      expect(text).toMatch(/Knowledge Item[^.]*optional/i);
    });

    it('skills page explains the story contract', () => {
      const page = readFlat('docs', 'skills.md');
      for (const term of [
        '## Story contract',
        STORY_TEMPLATE,
        STORY_CHECK,
        'incomplete story',
      ]) {
        expect(page).toContain(term);
      }
    });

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
