/** @jest-environment node */
import * as fs from 'fs';
import * as path from 'path';

const SKILLS = path.resolve(__dirname, '../../../../.ai/skills');

const read = (f: string) => fs.readFileSync(path.join(SKILLS, f), 'utf8');

/** Skills whose stack step sits under their own Phase 0 heading. */
const OWN_PHASE_0: Record<string, string> = {
  'dev-team-orchestrator': 'Phase 0 — Discovery',
  'dev-team-sub-max': 'Phase 0B — Stack Discovery',
  'feature-orchestrator': 'Phase 0: Skill Acquisition & Discovery',
  'planning-expert': 'Phase 0: Read-Only Forensic Discovery',
  'planning-expert-quick': 'Phase 0: Rapid Discovery',
};

/** Skills with a stack step; ai-impact-baseline's Phase 0 reads git only. */
const CONVERTED = fs
  .readdirSync(SKILLS)
  .filter((f) => f.endsWith('.md') && read(f).includes('Tech-Stack Discovery'))
  .map((f) => f.replace(/\.md$/, ''))
  .filter((name) => name !== 'ai-impact-baseline')
  .concat(Object.keys(OWN_PHASE_0));

it('finds the 28 skills that discover the stack', () => {
  expect(new Set(CONVERTED).size).toBe(28);
});

const SHORT = [
  'call `discover_stack` once',
  'reuse an earlier result',
  'never infer it from files',
  'if missing, say so and stop.',
];

describe('Phase 0 stack discovery', () => {
  it.each(CONVERTED)(
    '%s calls discover_stack, keeps get_skills, guesses no stack',
    (name) => {
      const text = fs.readFileSync(path.join(SKILLS, `${name}.md`), 'utf8');
      // A listed manifest may still be read for a non-stack fact (dev scripts).
      const heading = OWN_PHASE_0[name] ?? 'Tech-Stack Discovery';
      const section =
        text.match(
          new RegExp(
            `^#+ [^\\n]*${heading}[^\\n]*\\n[\\s\\S]*?(?=\\n#|(?![\\s\\S]))`,
            'm'
          )
        )?.[0] ?? '';
      const flat = section.replace(/\s+/g, ' ');
      for (const w of SHORT) expect(flat).toContain(w);
      // mission-control discovers in a gate, not a Phase 0 with get_skills.
      if (name !== 'mission-control') expect(flat).toMatch(/`get_skills?`/);
      expect(text).not.toMatch(/`package\.json`, `tsconfig\.json`/);
      expect(section).not.toMatch(
        /root configuration|tsconfig|pyproject|go\.mod|Cargo\.toml|pom\.xml|build\.gradle|csproj/
      );
    }
  );
});
