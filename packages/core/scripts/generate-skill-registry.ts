import * as fs from 'fs';
import matter from 'gray-matter';
import * as path from 'path';
import * as prettier from 'prettier';

import { fileURLToPath } from 'url';

import {
  artifactTypeEnum,
  frontmatterSchema,
  type SkillFrontmatter,
} from '../src/lib/skills/frontmatter-schema';
import { renderLauncher } from '../src/lib/skills/launcher-stub';
import { menuLineProblems } from '../src/lib/skills/menu-line';
import { missingPublicFields } from '../src/lib/skills/required-fields';
import { stripGuard, withGuard } from '../src/lib/skills/skill-guard';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '../../../');

const skillsDir = path.join(rootDir, '.ai/skills');
const skillsDocFile = path.join(rootDir, 'docs/skills.md');
// Shields.io endpoint badge: the README reads this file from `main`, so the
// "agent surfaces" count can never drift from the generated index.
const surfacesBadgeFile = path.join(
  rootDir,
  '.github/badges/agent-surfaces.json'
);
const graphFile = path.join(rootDir, '.ai/skills.graph.json');
const surfacesFile = path.join(rootDir, '.ai/agent-surfaces.json');

/**
 * The three skill/workflow domains this repo ships. Keyed by the short name
 * used by installer `--domains` flags; `domain` is the frontmatter value.
 * Agent-agnostic: no client ever appears here, only source locations.
 */
const DOMAINS = [
  {
    key: 'eng',
    pack: 'developer',
    skills: '.ai/skills',
    workflows: '.agents/workflows',
  },
  {
    key: 'pm',
    pack: 'pm',
    skills: '.ai/pm-skills',
    workflows: '.agents/pm-workflows',
  },
  {
    key: 'hr',
    pack: 'hr',
    skills: '.ai/hr-skills',
    workflows: '.agents/hr-workflows',
  },
] as const;

type Skill = SkillFrontmatter;

function parseSkills(): Skill[] {
  const files = fs
    .readdirSync(skillsDir)
    .filter((f: string) => f.endsWith('.md'));
  const skills: Skill[] = [];

  for (const file of files) {
    const filePath = path.join(skillsDir, file);
    const content = fs.readFileSync(filePath, 'utf8');
    const { data } = matter(content);

    try {
      skills.push(frontmatterSchema.parse(data));
    } catch (e) {
      console.error(`Invalid frontmatter in ${file}:`, e);
      process.exit(1);
    }
  }
  return skills.sort((a, b) => a.name.localeCompare(b.name));
}

function buildGraph(skills: Skill[]) {
  const nodes = skills.map((s) => ({
    name: s.name,
    phase: s.phase,
    ...(s.kind === 'orchestrator' ? { spans: s.spans || [] } : {}),
    kind: s.kind || 'skill',
    domain: s.domain,
    ownership: s.ownership,
    targets: s.targets,
    minModelClass: s.minModelClass,
    consumes: s.consumes || [],
    emits: s.emits || [],
    surface: s.surface,
    cost: s.cost,
  }));

  const edges: { from: string; to: string; type: 'requires' | 'suggests' }[] =
    [];
  const skillNames = new Set(skills.map((s) => s.name));

  for (const s of skills) {
    if (s.requires) {
      for (const req of s.requires) {
        edges.push({ from: s.name, to: req, type: 'requires' });
      }
    }
    if (s.suggests) {
      for (const sug of s.suggests) {
        edges.push({ from: s.name, to: sug, type: 'suggests' });
      }
    }
  }

  const artifactFlowMap = new Map<
    string,
    { emittedBy: Set<string>; consumedBy: Set<string> }
  >();
  for (const t of artifactTypeEnum.options) {
    artifactFlowMap.set(t, { emittedBy: new Set(), consumedBy: new Set() });
  }

  // The flow is per phase. An orchestrator spans several phases, so its types
  // stay on its node: here they would mark every phase it spans as an emitter
  // and a consumer.
  for (const s of skills) {
    const phases = s.kind !== 'orchestrator' && s.phase ? [s.phase] : [];
    for (const p of phases) {
      if (s.emits) {
        for (const e of s.emits) {
          if (!artifactFlowMap.has(e))
            artifactFlowMap.set(e, {
              emittedBy: new Set(),
              consumedBy: new Set(),
            });
          artifactFlowMap.get(e)!.emittedBy.add(p);
        }
      }
      if (s.consumes) {
        for (const c of s.consumes) {
          if (!artifactFlowMap.has(c))
            artifactFlowMap.set(c, {
              emittedBy: new Set(),
              consumedBy: new Set(),
            });
          artifactFlowMap.get(c)!.consumedBy.add(p);
        }
      }
    }
  }

  const artifactFlow = Array.from(artifactFlowMap.entries())
    .map(([type, flow]) => ({
      type,
      emittedBy: Array.from(flow.emittedBy).sort(),
      consumedBy: Array.from(flow.consumedBy).sort(),
    }))
    .filter((f) => f.emittedBy.length > 0 || f.consumedBy.length > 0);

  let hasErrors = false;
  for (const s of skills) {
    const kind = s.kind || 'skill';
    if (kind !== 'orchestrator' && !s.phase) {
      console.error(
        `Skill ${s.name} is not an orchestrator but lacks a 'phase'.`
      );
      hasErrors = true;
    }
    if (kind === 'orchestrator' && (!s.spans || s.spans.length === 0)) {
      console.error(`Skill ${s.name} is an orchestrator but lacks 'spans'.`);
      hasErrors = true;
    }
    if (s.requires) {
      for (const req of s.requires) {
        if (!skillNames.has(req)) {
          console.error(
            `Skill ${s.name} requires '${req}', which does not exist.`
          );
          hasErrors = true;
        }
      }
    }
    if (s.suggests) {
      for (const sug of s.suggests) {
        if (!skillNames.has(sug)) {
          console.error(
            `Skill ${s.name} suggests '${sug}', which does not exist.`
          );
          hasErrors = true;
        }
      }
    }
    if (s.consumes) {
      for (const c of s.consumes) {
        const flow = artifactFlowMap.get(c);
        if (!flow || flow.emittedBy.size === 0) {
          console.error(
            `Skill ${s.name} consumes '${c}', but it is emitted by NO skill/phase upstream.`
          );
          hasErrors = true;
        }
      }
    }
  }

  if (hasErrors) {
    console.error('Graph validation failed.');
    process.exit(1);
  }

  return {
    version: '1.0',
    generatedAt: new Date().toISOString(),
    nodes,
    edges,
    artifactFlow,
  };
}

// Extract the original table rows from README.md to preserve Description, How it works, Use Case text
// For simplicity and since we overwrote the file with a placeholder, I'll hardcode the known original rows
// to ensure we don't lose the "How it works" and "Use Case" columns which aren't in frontmatter.
const originalRows: Record<string, string[]> = {
  'accessibility-auditor': [
    'Specialized audit for Web Accessibility (A11y). Scans for contrast, semantics, and ARIA debt.',
    'Static analysis via `grep`, visual scrutiny of CSS, and read-only runtime DOM inspection.',
    'Ensuring WCAG 2.1 compliance and multi-viewport accessibility.',
  ],
  'planning-expert': [
    'The complete Planning Expert. Orchestrates deep pattern discovery, vertical slicing, and safe incremental delivery.',
    'Deep codebase audit followed by an atomic G-Stack blueprint and commit-ready task list.',
    'Breaking down complex Jira tickets or architectural refactors into test-driven steps.',
  ],
  'planning-expert-quick': [
    'Ultra-lean strategic planning. Optimized for speed, token efficiency, and rapid MVC delivery.',
    'Anchors tech stack followed by a condensed W/W/H blueprint and rapid execution cycle.',
    'Common, less complex, lite-weight tasks where velocity is the priority.',
  ],
  'regression-bug-fix': [
    'Unified remediation engine for resolving QA, Design Review (DR), and Regression feedback.',
    'Maps feedback to code impact, generates a localized remediation plan, and verifies the fix against regressions.',
    'Fixing "Login button misaligned" or "API returning 500" after a QA pass.',
  ],
  'code-review-checklist': [
    'High-density pre-commit quality auditor for verifying functionality and G-Stack standards.',
    'Analyzes local diffs against 4 gates (Spec, SOLID, A11y, Evidence), ensuring zero `any` types and compliance.',
    'Rapid local verification before running `./.ai/rtk-run run create-pr`.',
  ],
  'clean-code': [
    'Architectural auditor enforcing SOLID principles and programmatic standards (KISS, DRY, YAGNI).',
    'Scans for "God Objects" and tight coupling. Recommends strategy patterns and colocation of code.',
    'Checking a new feature branch before merging to prevent technical debt.',
  ],
  'security-audit': [
    'Cross-platform security scanner detecting malware, prompt injection, and exfiltration.',
    'Scans skills, scripts, and inputs for malicious patterns (`curl \\| bash`, `eval()`).',
    'Running on agent-generated scripts to ensure no backdoors are introduced.',
  ],
  'pr-automator': [
    'Automates G-Stack Pull Requests with synthesized diffs and verification evidence.',
    'Fetches visual proof (screenshots) and maps code changes to the original Strategic Mission.',
    'Finalizing a feature branch into a professional, evidence-backed PR.',
  ],
  'visual-verifier': [
    'Captures before/after screen evidence for visual smoke testing.',
    'Runs local app via Playwright and captures Desktop/Mobile screenshots for the PR body.',
    'Proving that a CSS fix works as intended across different viewports.',
  ],
  'changelog-generator': [
    'Transforms Git history into user-facing release notes with strict noise filtering.',
    'Ingests `git log`, groups by semantic commit type, filters noise, and formats to Markdown.',
    'Generating clean release notes for stakeholders.',
  ],
  'daily-standup': [
    'Generates a daily status update by analyzing 48h of git activity and task progress.',
    'Categorizes commits, assess blockers, and generates a rolling report using a professional standup template.',
    'Automating your daily update or summarizing work for a sync meeting.',
  ],
  ask: [
    'Expert technical advisor providing architectural insights and precise code snippets for manual implementation.',
    'Diagnostic research via Phase 0 discovery, followed by high-density technical advice and snippets.',
    'Q&A about the codebase or "How would I change this?" queries.',
  ],
  'product-strategist': [
    'Strategic roadmap auditor validating market positioning and Impact vs. Effort.',
    'Scans metrics and positioning to ensure current implementation work maps to high-ROI customer goals.',
    'Auditing a proposed feature list against the core product vision.',
  ],
  'feature-design-assistant': [
    'Architectural discovery engine for pre-implementation prototyping.',
    'Discovers existing patterns and generates technical specs before the first line of code is written.',
    'High-level ideation for a new service or module.',
  ],
  'feature-orchestrator': [
    'Three-Phase Engine — Research -> Plan -> Implement for a single feature (chat-safe, IDE-executing).',
    'Chains specialist skills (design assistant, planning expert/decomposer, the review audits) into a governed, runtime-aware loop.',
    'Use from the feature-discovery chat to drive a single-feature change end-to-end in the sandbox app.',
  ],
  'style-logic-exporter': [
    'Extraction engine for transforming CSS/Tailwind logic into portable design tokens for Figma.',
    'Scans style sheets and theme configurations to extract variables, colors, and typography metrics.',
    'Syncing code-based styling with design systems or external documentation.',
  ],
  'technical-debt-auditor': [
    'Scans codebase for anti-patterns, complexity hotspots, and architectural drift.',
    'Metrics-driven analysis combined with G-Stack methodology to prioritize refactoring tasks.',
    'Routine codebase maintenance and pre-refactoring audits.',
  ],
  'vertical-slice-decomposer': [
    'Decomposes user stories (optionally with design screenshots / Figma URLs) into thin, independently deployable vertical slices (<=2d) and emits ClickUp-ready tasks (title, technical details, dev technical prompt, design reference, beta-flag decision, mock-vs-real decision).',
    'Phase 0 stack + domain-boundary + design-input discovery, then a deployability-test + BDD + design-state slicing engine, a persistent Slice Ledger for multi-turn anti-drift, and a fixed Output Contract per task.',
    'Turning brownfield/greenfield stories and designs into 2-day, dark-releasable slices under Trunk-Based Development.',
  ],
  'qa-handover-generator': [
    'Produces a QA handover + universal smoke-test criteria document for a changed feature and delivers it to ClickUp.',
    'Performs Phase 0 G-Stack discovery of state architecture, maps components to server-driven vs client-side patterns, and renders ClickUp markup via the clickup-format module.',
    'Generating high-fidelity QA handovers and smoke test checklists for developers and automated testing agents.',
  ],
};

const PHASE_ORDER = [
  'intent',
  'specify',
  'plan',
  'build',
  'review',
  'deploy',
  'scale',
  'polish',
  'maintain',
];

const PHASE_DESCRIPTIONS: Record<string, string> = {
  intent: 'Strategic alignment, market analysis, and product requirements.',
  specify: 'Design system, architecture, and technical specifications.',
  plan: 'Decomposition, vertical slicing, and execution planning.',
  build: 'Implementation, refactoring, and feature development.',
  review: 'Quality assurance, code review, accessibility, and security.',
  deploy: 'Release notes, changelogs, and environment preparation.',
  scale: 'Performance budgets, capacity planning, and optimization.',
  polish: 'Design tokens extraction and final UI refinements.',
  maintain: 'Technical debt auditing, onboarding, and repo intelligence.',
};

function generateReadmeTable(skills: Skill[]): string {
  let table = `<!-- SKILLS_TABLE:START -->\n\n`;

  const publicSkills = skills.filter((s) => s.surface === 'public');

  const categorized = new Map<string, Skill[]>();
  const uncategorized: Skill[] = [];

  for (const s of publicSkills) {
    if (s.kind === 'orchestrator') {
      if (!categorized.has('Orchestrators'))
        categorized.set('Orchestrators', []);
      categorized.get('Orchestrators')!.push(s);
    } else if (s.kind === 'policy') {
      if (!categorized.has('Policies')) categorized.set('Policies', []);
      categorized.get('Policies')!.push(s);
    } else if (s.kind === 'report') {
      if (!categorized.has('Reports')) categorized.set('Reports', []);
      categorized.get('Reports')!.push(s);
    } else if (s.phase && PHASE_ORDER.includes(s.phase)) {
      if (!categorized.has(s.phase)) {
        categorized.set(s.phase, []);
      }
      categorized.get(s.phase)!.push(s);
    } else {
      uncategorized.push(s);
      if (s.phase) {
        console.error(
          'ERROR: Skill ' + s.name + " has unrecognised phase '" + s.phase + "'"
        );
      } else {
        console.error('ERROR: Skill ' + s.name + ' has no phase');
      }
    }
  }

  if (uncategorized.length > 0) {
    console.error(
      'ERROR: Uncategorised skills found. All public skills must have a valid phase or be an orchestrator/policy/report.'
    );
    process.exit(1);
  }

  console.log('✅ Uncategorised group is EMPTY for all public skills.');

  const getRow = (s: Skill) => {
    const description = s.description.replace(/\n/g, ' ');
    let how = s.how || '-';
    let useCase = s.useCase || '-';
    if (originalRows[s.name]) {
      if (how === '-') {
        how = originalRows[s.name][1];
      }
      if (useCase === '-') {
        useCase = originalRows[s.name][2];
      }
    }
    const modesStr = s.modes.join(', ');
    return `| **\`${s.name}\`** | ${description} | ${how} | ${useCase} | ${modesStr} | ${s.cost} |\n`;
  };

  const renderCategory = (title: string, catSkills: Skill[]) => {
    if (catSkills.length === 0) return '';
    const capitalizedTitle = title.charAt(0).toUpperCase() + title.slice(1);
    let res = `### ${capitalizedTitle}\n\n`;
    if (PHASE_DESCRIPTIONS[title]) {
      res += `${PHASE_DESCRIPTIONS[title]}\n\n`;
    }
    res += `| Skill | Description | How it works | Use Case | Modes | Est. Context Footprint |\n`;
    res += `| :--- | :--- | :--- | :--- | :--- | :--- |\n`;
    for (const s of catSkills) {
      res += getRow(s);
    }
    res += `\n`;
    return res;
  };

  for (const phase of PHASE_ORDER) {
    const phaseSkills = categorized.get(phase) || [];
    table += renderCategory(phase, phaseSkills);
  }

  if (categorized.has('Orchestrators')) {
    table += renderCategory('Orchestrators', categorized.get('Orchestrators')!);
  }
  if (categorized.has('Policies')) {
    table += renderCategory('Policies', categorized.get('Policies')!);
  }
  if (categorized.has('Reports')) {
    table += renderCategory('Reports', categorized.get('Reports')!);
  }

  // We no longer render the Uncategorised section because the build fails above if any exist.

  table += `### Internal Skills\n\n`;
  table += `| Skill | Description | Modes | Est. Context Footprint |\n`;
  table += `| :--- | :--- | :--- | :--- |\n`;

  const internalSkills = skills.filter((s) => s.surface === 'internal');
  for (const s of internalSkills) {
    const desc = s.description.replace(/\n/g, ' ');
    const modesStr = s.modes.join(', ');
    table += `| **\`${s.name}\`** | ${desc} | ${modesStr} | ${s.cost} |\n`;
  }

  table += `\n<!-- SKILLS_TABLE:END -->`;
  return table;
}

function injectTable(readmeContent: string, newTable: string): string {
  // If we placed [[TABLE_PLACEHOLDER]] with the helper script, simply replace it
  if (readmeContent.includes('[[TABLE_PLACEHOLDER]]')) {
    return readmeContent.replace('[[TABLE_PLACEHOLDER]]', () => newTable);
  }

  // Otherwise try replacing the markers
  const startMarker = '<!-- SKILLS_TABLE:START -->';
  const endMarker = '<!-- SKILLS_TABLE:END -->';

  if (
    readmeContent.includes(startMarker) &&
    readmeContent.includes(endMarker)
  ) {
    const regex = new RegExp(`${startMarker}[\\s\\S]*?${endMarker}`);
    return readmeContent.replace(regex, () => newTable);
  }

  return readmeContent;
}

/**
 * Compare a generated JSON artifact against what is on disk, ignoring the
 * `generatedAt` timestamp so a regeneration with no content change is a no-op.
 */
function isJsonDifferent(file: string, nextJson: string): boolean {
  let current = '';
  try {
    current = fs.readFileSync(file, 'utf8');
  } catch {
    return true;
  }
  if (!current) return true;
  try {
    const a = JSON.parse(current);
    const b = JSON.parse(nextJson);
    a.generatedAt = '';
    b.generatedAt = '';
    return JSON.stringify(a) !== JSON.stringify(b);
  } catch {
    return true;
  }
}

type SurfaceEntry = {
  name: string;
  /**
   * The identifier `get_skills` actually accepts. `readSkill()` resolves by
   * FILENAME, while `skill` is the frontmatter `name` and need not be a
   * filename, so launcher names must be resolved through this field rather
   * than through `skill`.
   */
  fetchName: string;
  skill: string;
  /** Declared frontmatter estimate, e.g. "~2000 tokens". */
  cost: string;
  /** Measured size of the skill file in tokens (bytes / 4). */
  costTokens: number;
  domain: string;
  domainKey: string;
  description: string;
  /** Who the skill is for (frontmatter `audience`); empty when not set. */
  audience: string[];
  /** The menu heading (frontmatter `category`); null when not set. */
  category: string | null;
  /** The install group: frontmatter `pack`, or else the skill's folder. */
  pack: string;
  workflowPath: string | null;
  surface: string;
  modes: string[];
  kind: string;
  /** The one line the `/` menu shows (frontmatter `summary`); null when not set. */
  summary: string | null;
  mcpCallable: boolean;
  ideEligible: boolean;
};

/**
 * Read every skill in a domain directory. Unlike parseSkills(), this is lenient:
 * the strict Zod gate already guards `.ai/skills`, and pm/hr skills only need
 * the handful of fields the surface index consumes.
 */
function readDomainSkills({ skills: dir, pack }: (typeof DOMAINS)[number]) {
  const abs = path.join(rootDir, dir);
  if (!fs.existsSync(abs)) return [];
  return fs
    .readdirSync(abs)
    .filter((f: string) => f.endsWith('.md'))
    .sort()
    .map((file: string) => {
      const raw = fs.readFileSync(path.join(abs, file));
      const { data } = matter(raw.toString('utf8'));
      return {
        // `name` is what get_skills expects; `slug` is the on-disk identifier and
        // the only safe basis for generating command files.
        name: String(data.name ?? file.replace(/\.md$/, '')),
        slug: file.replace(/\.md$/, ''),
        description: String(data.description ?? '')
          .trim()
          .replace(/\s+/g, ' '),
        surface: String(data.surface ?? 'public'),
        audience: Array.isArray(data.audience) ? data.audience.map(String) : [],
        category: data.category == null ? null : String(data.category),
        pack: String(data.pack ?? pack),
        modes: Array.isArray(data.modes) ? data.modes.map(String) : [],
        kind: String(data.kind ?? 'skill'),
        domain: String(data.domain ?? ''),
        cost: String(data.cost ?? '').trim(),
        summary: data.summary ? String(data.summary).trim() : null,
        // Measured, not declared: the drift gate below compares the two so a
        // stale hand-authored estimate cannot silently mislead callers.
        costTokens: Math.ceil(
          Buffer.byteLength(stripGuard(raw.toString('utf8'))) / 4
        ),
      };
    });
}

/**
 * Resolve which skill a workflow launcher actually invokes. Workflow file names
 * routinely differ from the skill they call (e.g. `plan` -> `planning-expert`),
 * so the mapping is read from the body rather than assumed from the filename.
 * Candidates containing `$` are template artifacts and are discarded.
 */
function resolveWorkflowSkill(
  body: string,
  known: Set<string>
): { skill: string | null; reason?: string } {
  const candidates = Array.from(
    body.matchAll(/`?skillName`?:\s*"([^"]*)"/g),
    (m) => m[1].trim()
  ).filter((c) => c.length > 0 && !c.includes('$'));

  const valid = candidates.filter((c) => known.has(c));
  if (valid.length > 0) return { skill: valid[0] };
  if (candidates.length > 0)
    return { skill: null, reason: `names unknown skill "${candidates[0]}"` };
  return { skill: null, reason: 'declares no usable skillName' };
}

/**
 * Build the agent-agnostic surface index consumed by every installer adapter.
 * Eligibility rule: an item is offered to an IDE when a workflow launcher
 * exists for it (explicit intent), or when it is a public, MCP-callable skill.
 */
function buildAgentSurfaces(): { entries: SurfaceEntry[]; errors: string[] } {
  const entries: SurfaceEntry[] = [];
  const errors: string[] = [];

  // Skills resolve across domains: a PM workflow may legitimately launch an
  // engineering skill, so the lookup is global while ownership stays per-domain.
  const byName = new Map<string, ReturnType<typeof readDomainSkills>[number]>();
  for (const domain of DOMAINS) {
    for (const skill of readDomainSkills(domain)) {
      if (!byName.has(skill.name)) byName.set(skill.name, skill);
    }
  }
  const known = new Set(byName.keys());
  const claimed = new Set<string>();

  // Pass 1: every workflow launcher, across all domains, so a cross-domain
  // claim is registered before standalone skills are considered.
  for (const domain of DOMAINS) {
    const wfDir = path.join(rootDir, domain.workflows);
    const workflows = fs.existsSync(wfDir)
      ? fs
          .readdirSync(wfDir)
          .filter((f: string) => f.endsWith('.md'))
          .sort()
      : [];

    for (const file of workflows) {
      const name = file.replace(/\.md$/, '');
      const relPath = `${domain.workflows}/${file}`;
      const body = fs.readFileSync(path.join(wfDir, file), 'utf8');
      const { skill, reason } = resolveWorkflowSkill(body, known);

      if (!skill) {
        errors.push(`${relPath}: ${reason}`);
        continue;
      }

      const meta = byName.get(skill)!;
      claimed.add(skill);
      const { data } = matter(body);
      entries.push({
        name,
        fetchName: meta.slug,
        skill,
        cost: meta.cost,
        costTokens: meta.costTokens,
        domain: meta.domain || domain.key,
        domainKey: domain.key,
        description: String(data.description ?? meta.description)
          .trim()
          .replace(/\s+/g, ' '),
        audience: meta.audience,
        category: meta.category,
        pack: meta.pack,
        workflowPath: relPath,
        surface: meta.surface,
        modes: meta.modes,
        kind: meta.kind,
        summary: meta.summary,
        mcpCallable: meta.modes.includes('mcp'),
        ideEligible: true,
      });
    }
  }

  // Pass 2: skills that no workflow launches, offered on their own merits.
  for (const domain of DOMAINS) {
    for (const skill of readDomainSkills(domain)) {
      if (claimed.has(skill.name)) continue;
      const mcpCallable = skill.modes.includes('mcp');
      entries.push({
        name: skill.slug,
        fetchName: skill.slug,
        skill: skill.name,
        cost: skill.cost,
        costTokens: skill.costTokens,
        domain: skill.domain || domain.key,
        domainKey: domain.key,
        description: skill.description,
        audience: skill.audience,
        category: skill.category,
        pack: skill.pack,
        workflowPath: null,
        surface: skill.surface,
        modes: skill.modes,
        kind: skill.kind,
        summary: skill.summary,
        mcpCallable,
        ideEligible: skill.surface === 'public' && mcpCallable,
      });
    }
  }

  entries.sort((a, b) => a.name.localeCompare(b.name));

  for (const e of entries) {
    if (e.ideEligible && !e.mcpCallable) {
      errors.push(
        `${e.name}: offered to IDEs but skill "${e.skill}" does not declare mode "mcp"`
      );
    }
  }

  return { entries, errors };
}

/**
 * Each launcher as `renderLauncher` writes it from the launcher's own
 * frontmatter and the skill it names. Returns the launchers that differ, and
 * rewrites them when `write` is set. A launcher with no frontmatter or no known
 * skill is left to buildAgentSurfaces, which refuses it.
 */
function syncLaunchers(write: boolean): string[] {
  const slugOf = new Map<string, string>();
  for (const domain of DOMAINS)
    for (const skill of readDomainSkills(domain))
      if (!slugOf.has(skill.name)) slugOf.set(skill.name, skill.slug);
  const known = new Set(slugOf.keys());
  const stale: string[] = [];
  for (const domain of DOMAINS) {
    const dir = path.join(rootDir, domain.workflows);
    if (!fs.existsSync(dir)) continue;
    for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.md'))) {
      const current = fs.readFileSync(path.join(dir, file), 'utf8');
      const frontmatter = /^---\n[\s\S]*?\n---\n/.exec(current)?.[0];
      const { skill } = resolveWorkflowSkill(current, known);
      if (!frontmatter || !skill) continue;
      const next = renderLauncher({ frontmatter, skill: slugOf.get(skill)! });
      if (next === current) continue;
      stale.push(file);
      if (write) fs.writeFileSync(path.join(dir, file), next);
    }
  }
  return stale;
}

/**
 * Each skill source with its `# tls-guard:` lines right after the opening
 * `---` (lib/skills/skill-guard.ts). Returns the files whose guard is missing,
 * edited or misplaced, and rewrites them when `write` is set.
 */
function syncGuards(write: boolean): string[] {
  const stale: string[] = [];
  for (const domain of DOMAINS) {
    const dir = path.join(rootDir, domain.skills);
    if (!fs.existsSync(dir)) continue;
    for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.md'))) {
      const current = fs.readFileSync(path.join(dir, file), 'utf8');
      const next = withGuard(current, file.replace(/\.md$/, ''));
      if (next === current) continue;
      stale.push(`${domain.skills}/${file}`);
      if (write) fs.writeFileSync(path.join(dir, file), next);
    }
  }
  return stale;
}

async function main() {
  const isCheck = process.argv.includes('--check');
  let outputDest = '';
  if (isCheck) {
    const checkIndex = process.argv.indexOf('--check');
    if (
      checkIndex + 1 < process.argv.length &&
      !process.argv[checkIndex + 1].startsWith('-')
    ) {
      outputDest = process.argv[checkIndex + 1];
    }
  }

  const skills = parseSkills();

  const graphObj = buildGraph(skills);
  const newGraphJson = JSON.stringify(graphObj, null, 2) + '\n';

  const newTable = generateReadmeTable(skills);

  const missing = DOMAINS.flatMap((domain) =>
    readDomainSkills(domain).flatMap((skill) =>
      missingPublicFields({ ...skill, file: `${skill.slug}.md` })
    )
  );
  if (missing.length > 0) {
    for (const line of missing)
      console.error(`generate-skill-registry: ${line}`);
    process.exit(1);
  }

  const { entries: surfaceEntries, errors: surfaceErrors } =
    buildAgentSurfaces();
  if (surfaceErrors.length > 0) {
    console.error('Agent surface index is invalid:');
    for (const err of surfaceErrors) console.error(`  - ${err}`);
    process.exit(1);
  }
  const menuProblems = surfaceEntries.flatMap((e) =>
    menuLineProblems(e).map(
      (problem) => `generate-skill-registry: ${e.fetchName}.md: ${problem}`
    )
  );
  if (menuProblems.length > 0) {
    for (const problem of menuProblems) console.error(problem);
    process.exit(1);
  }
  const newSurfacesJson =
    JSON.stringify(
      {
        version: 1,
        generatedAt: new Date().toISOString(),
        entries: surfaceEntries,
      },
      null,
      2
    ) + '\n';

  const currentSkillsDoc = fs.readFileSync(skillsDocFile, 'utf8');
  const rawSkillsDoc = injectTable(currentSkillsDoc, newTable);
  const prettierConfig = await prettier.resolveConfig(skillsDocFile);
  const newSkillsDoc = await prettier.format(rawSkillsDoc, {
    ...prettierConfig,
    filepath: skillsDocFile,
  });

  const newSurfacesBadgeJson =
    JSON.stringify(
      {
        schemaVersion: 1,
        label: 'agent surfaces',
        message: String(surfaceEntries.length),
        color: 'blueviolet',
      },
      null,
      2
    ) + '\n';

  if (isCheck) {
    const unguarded = syncGuards(false);
    if (unguarded.length > 0) {
      for (const file of unguarded)
        console.error(`${file}: its tls-guard lines are missing or edited.`);
      console.error('Run npm run generate:registry to write them.');
      process.exit(1);
    }
    const handEdited = syncLaunchers(false);
    if (handEdited.length > 0) {
      for (const file of handEdited)
        console.error(`${file} does not match the generated launcher.`);
      console.error('Run npm run generate:registry to rewrite the launchers.');
      process.exit(1);
    }

    // A declared `cost:` that has drifted from the file it describes is worse
    // than no estimate: callers budget against it. 25% is wide enough to
    // survive ordinary edits and narrow enough to catch a stale number.
    const COST_DRIFT_TOLERANCE = 0.25;
    const drifted = surfaceEntries
      .map((e) => ({
        entry: e,
        declared: Number(e.cost.match(/[0-9]+/)?.[0] ?? NaN),
      }))
      .filter(
        ({ entry, declared }) =>
          Number.isFinite(declared) &&
          Math.abs(declared - entry.costTokens) / entry.costTokens >
            COST_DRIFT_TOLERANCE
      );

    if (drifted.length > 0) {
      console.error('Declared skill costs have drifted from the skill files:');
      for (const { entry, declared } of drifted) {
        console.error(
          `  - ${entry.name}: declared ~${declared}, measured ~${entry.costTokens}`
        );
      }
      process.exit(1);
    }

    if (outputDest) {
      fs.writeFileSync(`${outputDest}/skills-doc.tmp`, newSkillsDoc);
      fs.writeFileSync(`${outputDest}/skills.graph.json.tmp`, newGraphJson);
      fs.writeFileSync(
        `${outputDest}/agent-surfaces.json.tmp`,
        newSurfacesJson
      );
      fs.writeFileSync(
        `${outputDest}/agent-surfaces-badge.json.tmp`,
        newSurfacesBadgeJson
      );
    } else {
      if (fs.readFileSync(skillsDocFile, 'utf8') !== newSkillsDoc) {
        console.error('docs/skills.md skills table is out of date.');
        process.exit(1);
      }

      let currentGraph = '';
      try {
        currentGraph = fs.readFileSync(graphFile, 'utf8');
      } catch {
        // file doesn't exist
      }

      let isGraphDifferent = false;
      if (!currentGraph) {
        isGraphDifferent = true;
      } else {
        try {
          const parsedCurrent = JSON.parse(currentGraph);
          const parsedNew = JSON.parse(newGraphJson);
          parsedCurrent.generatedAt = '';
          parsedNew.generatedAt = '';
          if (JSON.stringify(parsedCurrent) !== JSON.stringify(parsedNew)) {
            isGraphDifferent = true;
          }
        } catch {
          isGraphDifferent = true;
        }
      }

      if (isGraphDifferent) {
        console.error(
          'Skill graph is out of date. Run npm run generate:registry to update.'
        );
        process.exit(1);
      }

      if (isJsonDifferent(surfacesFile, newSurfacesJson)) {
        console.error(
          'Agent surface index is out of date. Run npm run generate:registry to update.'
        );
        process.exit(1);
      }

      let currentBadge = '';
      try {
        currentBadge = fs.readFileSync(surfacesBadgeFile, 'utf8');
      } catch {
        // file doesn't exist
      }
      if (currentBadge !== newSurfacesBadgeJson) {
        console.error(
          'Agent surfaces badge is out of date. Run npm run generate:registry to update.'
        );
        process.exit(1);
      }

      console.log('Registry check passed.');
    }
  } else {
    syncGuards(true);
    syncLaunchers(true);
    fs.writeFileSync(skillsDocFile, newSkillsDoc);
    fs.writeFileSync(graphFile, newGraphJson);
    fs.writeFileSync(surfacesFile, newSurfacesJson);
    fs.mkdirSync(path.dirname(surfacesBadgeFile), { recursive: true });
    fs.writeFileSync(surfacesBadgeFile, newSurfacesBadgeJson);
    console.log(
      `Generated skill registry successfully (${surfaceEntries.length} agent surface entries).`
    );
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
