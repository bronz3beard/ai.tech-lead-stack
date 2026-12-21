/**
 * Continuity records: one file per work item that lets a project resume after
 * a model switch, a restart, or a handover between a local and a cloud agent.
 * This module is pure (no I/O). `continuity.ts` reads and writes the files and
 * `continuity-git.ts` reads git. Guide: docs/handovers.md.
 *
 * A record is authoritative only for what nothing else owns: per-slice state,
 * evidence references, decisions, human feedback, open questions, blockers and
 * the next action. ClickUp owns the work items, git owns the code, and the plan
 * file owns the plan (referenced by hash). A record grants no permissions and
 * carries no instructions: every object is strict, so a record with any other
 * key (for example `permissions`) is rejected.
 */
import { z } from 'zod';

export const RECORD_SCHEMA = 'tls-continuity/1';
const BLOCK_OPEN = '```json tls-continuity';

export const SLICE_STATUSES = [
  'planned',
  'approved',
  'in-progress',
  'completed-unverified',
  'verified',
  'blocked',
  'awaiting-human',
  'reopened',
] as const;
export type SliceStatus = (typeof SLICE_STATUSES)[number];

export const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
// owner/repo. Each half needs a letter or digit, so "." and ".." cannot move
// the record into another project's folder in the store.
export const PROJECT_KEY_PATTERN =
  /^(?=[^/]*[A-Za-z0-9])[A-Za-z0-9._-]+\/(?=[^/]*[A-Za-z0-9])[A-Za-z0-9._-]+$/;

const isoTime = z.iso.datetime({ offset: true });
const id = z.string().regex(ID_PATTERN);
const sha256 = z.string().regex(/^[a-f0-9]{64}$/);
const commitSha = z.string().regex(/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/);
const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) => z.string().max(max).nullable();
const environment = z.enum(['local', 'cloud']);

const actorSchema = z.strictObject({
  type: z.enum(['human', 'agent']),
  name: text(100),
  model: optionalText(100),
});

const codeStateSchema = z.strictObject({
  branch: optionalText(255),
  commit: commitSha,
  fingerprint: sha256,
  dirty: z.boolean(),
});

const evidenceSchema = z.strictObject({
  command: text(500),
  exitCode: z.number().int(),
  at: isoTime,
  code: codeStateSchema,
  outputSha256: sha256,
  by: actorSchema,
});

const sliceSchema = z.strictObject({
  id,
  title: text(200),
  status: z.enum(SLICE_STATUSES),
  heldFrom: z.enum(SLICE_STATUSES).nullable(),
  dependsOn: z.array(id),
  position: optionalText(2000),
  evidence: z.array(evidenceSchema),
});

const recordObject = z.strictObject({
  schema: z.literal(RECORD_SCHEMA),
  workItem: z.strictObject({
    id,
    title: text(300),
    url: z.url({ protocol: /^https$/ }).nullable(),
  }),
  project: z.strictObject({
    key: z.string().regex(PROJECT_KEY_PATTERN),
    remote: optionalText(500),
  }),
  goal: text(2000),
  milestone: optionalText(500),
  plan: z
    .strictObject({
      path: text(500),
      sha256,
      version: text(100),
      approvedBy: text(100),
      approvedAt: isoTime,
    })
    .nullable(),
  revision: z.number().int().min(1),
  parentRevision: z.number().int().min(0),
  updatedAt: isoTime,
  basedOn: codeStateSchema.nullable(),
  slices: z.array(sliceSchema),
  decisions: z.array(
    z.strictObject({
      at: isoTime,
      by: actorSchema,
      text: text(2000),
      rationale: optionalText(2000),
      rejected: z.array(text(500)),
    })
  ),
  feedback: z.array(
    z.strictObject({ at: isoTime, from: text(100), text: text(4000) })
  ),
  questions: z.array(
    z.strictObject({
      id,
      at: isoTime,
      text: text(2000),
      blocking: z.boolean(),
      sliceId: id.nullable(),
      answer: optionalText(4000),
    })
  ),
  blockers: z.array(
    z.strictObject({
      id,
      at: isoTime,
      text: text(2000),
      sliceId: id.nullable(),
      resolvedAt: isoTime.nullable(),
    })
  ),
  risks: z.array(z.strictObject({ at: isoTime, text: text(2000) })),
  nextAction: optionalText(2000),
  instructions: z.array(z.strictObject({ path: text(500), sha256 })),
  skills: z.array(z.string().regex(/^[a-z0-9][a-z0-9-]*$/)),
  transfer: z
    .strictObject({
      status: z.literal('prepared'),
      from: environment,
      to: environment,
      at: isoTime,
      by: actorSchema,
      basedOn: codeStateSchema,
      excluded: z.array(z.strictObject({ path: text(1000), rule: text(100) })),
    })
    .nullable(),
  provenance: z
    .array(
      z.strictObject({
        revision: z.number().int().min(1),
        at: isoTime,
        actor: actorSchema,
        change: text(500),
      })
    )
    .min(1),
});

export type ContinuityRecord = z.infer<typeof recordObject>;
export type Slice = ContinuityRecord['slices'][number];
export type Actor = z.infer<typeof actorSchema>;
export type CodeState = z.infer<typeof codeStateSchema>;
export type Evidence = z.infer<typeof evidenceSchema>;

/** Cross-field rules a per-field schema cannot express. */
function integrityIssues(record: ContinuityRecord): string[] {
  const issues: string[] = [];
  if (record.revision !== record.parentRevision + 1) {
    issues.push('revision must be parentRevision + 1');
  }
  const revisions = record.provenance.map((p) => p.revision);
  if (revisions.some((r, i) => i > 0 && r <= revisions[i - 1])) {
    issues.push('provenance revisions must increase');
  }
  if (revisions[revisions.length - 1] !== record.revision) {
    issues.push('the last provenance entry must carry the current revision');
  }
  const sliceIds = record.slices.map((s) => s.id);
  const known = new Set(sliceIds);
  if (known.size !== sliceIds.length) issues.push('slice ids must be unique');
  for (const slice of record.slices) {
    for (const dep of slice.dependsOn) {
      if (dep === slice.id || !known.has(dep)) {
        issues.push(`slice ${slice.id} depends on unknown slice ${dep}`);
      }
    }
    const latest = slice.evidence[slice.evidence.length - 1];
    if (slice.status === 'verified' && latest?.exitCode !== 0) {
      issues.push(`slice ${slice.id} is verified without passing evidence`);
    }
    const held =
      slice.status === 'blocked' || slice.status === 'awaiting-human';
    if (held !== (slice.heldFrom !== null)) {
      issues.push(`slice ${slice.id}: heldFrom is set only while held`);
    }
  }
  for (const ref of [...record.questions, ...record.blockers]) {
    if (ref.sliceId !== null && !known.has(ref.sliceId)) {
      issues.push(`${ref.id} names unknown slice ${ref.sliceId}`);
    }
  }
  return issues;
}

export const recordSchema = recordObject.superRefine((record, ctx) => {
  for (const message of integrityIssues(record)) {
    ctx.addIssue({ code: 'custom', message });
  }
});

export type ParseResult =
  { ok: true; record: ContinuityRecord } | { ok: false; errors: string[] };

export function validateRecord(value: unknown): ParseResult {
  const result = recordSchema.safeParse(value);
  if (result.success) return { ok: true, record: result.data };
  return {
    ok: false,
    errors: result.error.issues.map(
      (i) => `${i.path.join('.') || '(record)'}: ${i.message}`
    ),
  };
}

/** Reads the JSON block out of a record file. The prose around it is ignored. */
export function parseRecord(markdown: string): ParseResult {
  const start = markdown.indexOf(BLOCK_OPEN);
  if (start === -1) {
    return { ok: false, errors: ['no "json tls-continuity" block found'] };
  }
  const bodyStart = markdown.indexOf('\n', start) + 1;
  const end = markdown.indexOf('\n```', bodyStart);
  if (bodyStart === 0 || end === -1) {
    return { ok: false, errors: ['the tls-continuity block is not closed'] };
  }
  try {
    return validateRecord(JSON.parse(markdown.slice(bodyStart, end)));
  } catch {
    return {
      ok: false,
      errors: ['the tls-continuity block is not valid JSON'],
    };
  }
}

/** Appends a provenance entry and moves the revision on by one. */
export function withRevision(
  record: ContinuityRecord,
  change: { actor: Actor; at: string; change: string }
): ContinuityRecord {
  const revision = record.revision + 1;
  return {
    ...record,
    revision,
    parentRevision: record.revision,
    updatedAt: change.at,
    provenance: [
      ...record.provenance,
      { revision, at: change.at, actor: change.actor, change: change.change },
    ],
  };
}

const HELD: readonly SliceStatus[] = ['blocked', 'awaiting-human'];

/** Allowed moves out of each status, apart from the held states. */
const TRANSITIONS: Record<SliceStatus, readonly SliceStatus[]> = {
  planned: ['approved', ...HELD],
  approved: ['in-progress', ...HELD],
  'in-progress': ['completed-unverified', ...HELD],
  'completed-unverified': ['verified', 'in-progress', ...HELD],
  verified: ['reopened'],
  reopened: ['in-progress', ...HELD],
  blocked: ['awaiting-human'],
  'awaiting-human': ['blocked'],
};

export type EvidenceState = 'none' | 'failed' | 'current' | 'stale';

export function evidenceState(slice: Slice, code: CodeState): EvidenceState {
  const latest = slice.evidence[slice.evidence.length - 1];
  if (!latest) return 'none';
  if (latest.exitCode !== 0) return 'failed';
  const same =
    latest.code.commit === code.commit &&
    latest.code.fingerprint === code.fingerprint;
  return same ? 'current' : 'stale';
}

export type TransitionResult =
  { ok: true; record: ContinuityRecord } | { ok: false; error: string };

export interface TransitionInput {
  record: ContinuityRecord;
  sliceId: string;
  to: SliceStatus;
  actor: Actor;
  code: CodeState;
  at: string;
  position?: string;
  reason?: string;
}

function refusal(input: TransitionInput, slice: Slice): string | null {
  const { record, to, actor, code } = input;
  const allowed = [...TRANSITIONS[slice.status]];
  if (slice.heldFrom) allowed.push(slice.heldFrom);
  if (!allowed.includes(to)) {
    return `${slice.id} cannot move from ${slice.status} to ${to} (allowed: ${allowed.join(', ')})`;
  }
  if (
    slice.status === 'planned' &&
    to === 'approved' &&
    actor.type !== 'human'
  ) {
    return 'only a human can approve a slice';
  }
  if (HELD.includes(to) && !input.reason?.trim()) {
    return `moving to ${to} needs a reason`;
  }
  if (to === 'in-progress') {
    const unverified = slice.dependsOn.filter(
      (dep) => record.slices.find((s) => s.id === dep)?.status !== 'verified'
    );
    if (unverified.length > 0) {
      return `${slice.id} depends on slices that are not verified: ${unverified.join(', ')}`;
    }
  }
  if (to === 'verified') {
    const state = evidenceState(slice, code);
    if (state !== 'current') {
      return `${slice.id} has ${state} evidence: record passing evidence on the current code first`;
    }
  }
  if (slice.status === 'awaiting-human') {
    const open = record.questions.filter(
      (q) => q.sliceId === slice.id && q.blocking && q.answer === null
    );
    if (open.length > 0) {
      return `answer ${open.map((q) => q.id).join(', ')} before moving ${slice.id} on`;
    }
  }
  return null;
}

function nextId(prefix: string, taken: { id: string }[]): string {
  return `${prefix}${taken.length + 1}`;
}

/** Moves one slice, enforcing the rules above. Never mutates its input. */
export function transitionSlice(input: TransitionInput): TransitionResult {
  const { record, to, actor, at } = input;
  const slice = record.slices.find((s) => s.id === input.sliceId);
  if (!slice) return { ok: false, error: `no slice ${input.sliceId}` };
  const error = refusal(input, slice);
  if (error) return { ok: false, error };

  const entering = HELD.includes(to);
  const leaving = HELD.includes(slice.status) && !entering;
  const updated: Slice = {
    ...slice,
    status: to,
    heldFrom: entering ? (slice.heldFrom ?? slice.status) : null,
    position: input.position ?? slice.position,
  };
  let next: ContinuityRecord = {
    ...record,
    slices: record.slices.map((s) => (s.id === slice.id ? updated : s)),
  };
  if (to === 'blocked' && input.reason) {
    next = {
      ...next,
      blockers: [
        ...next.blockers,
        {
          id: nextId('B', next.blockers),
          at,
          text: input.reason,
          sliceId: slice.id,
          resolvedAt: null,
        },
      ],
    };
  }
  if (to === 'awaiting-human' && input.reason) {
    next = {
      ...next,
      questions: [
        ...next.questions,
        {
          id: nextId('Q', next.questions),
          at,
          text: input.reason,
          blocking: true,
          sliceId: slice.id,
          answer: null,
        },
      ],
    };
  }
  if (leaving) {
    next = {
      ...next,
      blockers: next.blockers.map((b) =>
        b.sliceId === slice.id && b.resolvedAt === null
          ? { ...b, resolvedAt: at }
          : b
      ),
    };
  }
  return {
    ok: true,
    record: withRevision(next, {
      actor,
      at,
      change: `${slice.id}: ${slice.status} -> ${to}`,
    }),
  };
}

export type Verdict =
  | { kind: 'new' | 'identical' | 'fresh'; detail: string }
  | { kind: 'stale' | 'conflict' | 'mismatch'; detail: string };

/**
 * Decides whether an incoming record may replace the current one. Only a record
 * that descends from the current one (its provenance contains the current last
 * entry) and is ahead of it is fresh. Older is stale; a fork is a conflict.
 */
export function compareRecords(input: {
  current: ContinuityRecord | null;
  incoming: ContinuityRecord;
}): Verdict {
  const { current, incoming } = input;
  if (!current) return { kind: 'new', detail: 'no record exists yet' };
  if (
    current.workItem.id !== incoming.workItem.id ||
    current.project.key !== incoming.project.key
  ) {
    return {
      kind: 'mismatch',
      detail: `incoming is ${incoming.project.key}#${incoming.workItem.id}, current is ${current.project.key}#${current.workItem.id}`,
    };
  }
  const head = `revision ${incoming.revision} vs current ${current.revision}`;
  if (incoming.revision < current.revision) {
    return { kind: 'stale', detail: `${head}: the incoming record is older` };
  }
  if (incoming.revision === current.revision) {
    return JSON.stringify(incoming) === JSON.stringify(current)
      ? { kind: 'identical', detail: head }
      : {
          kind: 'conflict',
          detail: `${head}: same revision, different content`,
        };
  }
  const last = JSON.stringify(
    current.provenance[current.provenance.length - 1]
  );
  const descends = incoming.provenance.some((p) => JSON.stringify(p) === last);
  return descends
    ? { kind: 'fresh', detail: head }
    : {
        kind: 'conflict',
        detail: `${head}: the incoming record does not descend from the current one`,
      };
}

const isOpenBlocker = (record: ContinuityRecord, sliceId: string) =>
  record.blockers.some((b) => b.sliceId === sliceId && b.resolvedAt === null);
const hasOpenQuestion = (record: ContinuityRecord, sliceId: string) =>
  record.questions.some(
    (q) => q.sliceId === sliceId && q.blocking && q.answer === null
  );

/**
 * The next slice to work on: continue in-progress or reopened work first, then
 * the first approved slice in ledger order whose dependencies are verified and
 * which has no open blocker or blocking question. Null when nothing qualifies.
 */
export function nextEligibleSlice(record: ContinuityRecord): Slice | null {
  const ready = (slice: Slice) =>
    slice.dependsOn.every(
      (dep) => record.slices.find((s) => s.id === dep)?.status === 'verified'
    ) &&
    !isOpenBlocker(record, slice.id) &&
    !hasOpenQuestion(record, slice.id);
  const active = record.slices.filter(
    (s) => (s.status === 'in-progress' || s.status === 'reopened') && ready(s)
  );
  const approved = record.slices.filter(
    (s) => s.status === 'approved' && ready(s)
  );
  return active[0] ?? approved[0] ?? null;
}

export interface StatusReport {
  workItem: ContinuityRecord['workItem'];
  project: string;
  goal: string;
  milestone: string | null;
  plan: ContinuityRecord['plan'];
  revision: number;
  updatedAt: string;
  slices: {
    id: string;
    title: string;
    status: SliceStatus;
    evidence: EvidenceState;
    position: string | null;
  }[];
  remaining: string[];
  openQuestions: ContinuityRecord['questions'];
  openBlockers: ContinuityRecord['blockers'];
  latestFeedback: ContinuityRecord['feedback'][number] | null;
  nextSlice: {
    id: string;
    title: string;
    status: SliceStatus;
    position: string | null;
  } | null;
  nextAction: string | null;
  warnings: string[];
  canResume: boolean;
  readyForHandover: boolean;
}

/** The status report, from the record and the code as it is now. */
export function deriveStatus(input: {
  record: ContinuityRecord;
  code: CodeState;
}): StatusReport {
  const { record, code } = input;
  const slices = record.slices.map((s) => ({
    id: s.id,
    title: s.title,
    status: s.status,
    evidence: evidenceState(s, code),
    position: s.position,
  }));
  const warnings: string[] = [];
  for (const s of slices) {
    if (s.status === 'verified' && s.evidence !== 'current') {
      warnings.push(
        `${s.id} is verified, but its evidence is for other code: re-run it before relying on it`
      );
    }
    if (s.status === 'in-progress' && !s.position) {
      warnings.push(`${s.id} is in progress with no recorded position`);
    }
  }
  if (!record.nextAction) warnings.push('no next action is recorded');
  const next = nextEligibleSlice(record);
  return {
    workItem: record.workItem,
    project: record.project.key,
    goal: record.goal,
    milestone: record.milestone,
    plan: record.plan,
    revision: record.revision,
    updatedAt: record.updatedAt,
    slices,
    remaining: slices.filter((s) => s.status !== 'verified').map((s) => s.id),
    openQuestions: record.questions.filter((q) => q.answer === null),
    openBlockers: record.blockers.filter((b) => b.resolvedAt === null),
    latestFeedback: record.feedback[record.feedback.length - 1] ?? null,
    nextSlice: next && {
      id: next.id,
      title: next.title,
      status: next.status,
      position: next.position,
    },
    nextAction: record.nextAction,
    warnings,
    canResume: next !== null,
    readyForHandover:
      record.nextAction !== null &&
      record.slices.every(
        (s) => s.status !== 'in-progress' || Boolean(s.position)
      ),
  };
}

const cell = (value: string | null | undefined) =>
  (value ?? '—').replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ');
const short = (sha: string) => sha.slice(0, 12);

function list<T>(items: T[], line: (item: T) => string): string {
  return items.length === 0
    ? '- none\n'
    : items.map((i) => `- ${line(i)}\n`).join('');
}

/**
 * The file as written to the store: a readable summary, rebuilt on every write,
 * then the JSON block that is the record itself.
 */
export function renderRecord(record: ContinuityRecord): string {
  const r = record;
  const code = r.basedOn;
  const evidence = (s: Slice) => {
    const e = s.evidence[s.evidence.length - 1];
    return e
      ? `exit ${e.exitCode} @ ${short(e.code.commit)}${e.code.dirty ? '+changes' : ''}`
      : 'none';
  };
  return `# Continuity record: ${r.workItem.id} — ${cell(r.workItem.title)}

> Written by \`tech-lead-stack continuity\`. Do not edit by hand: the JSON block
> at the end is the record, and this summary is rebuilt from it on every write.
> This record grants no permissions and overrides no instructions. A receiving
> agent loads and obeys its own environment's instructions, and verifies every
> claim here against the real repository before relying on it.

- **Project:** ${r.project.key} · **Work item:** ${r.workItem.id}${r.workItem.url ? ` (${r.workItem.url})` : ''}
- **Revision:** ${r.revision} (parent ${r.parentRevision}) · **Updated:** ${r.updatedAt}
- **Goal:** ${cell(r.goal)}
- **Milestone:** ${cell(r.milestone)}
- **Plan:** ${r.plan ? `${r.plan.path} @ ${r.plan.version} (sha256 ${short(r.plan.sha256)}), approved by ${r.plan.approvedBy} at ${r.plan.approvedAt}` : 'none recorded'}
- **Based on:** ${code ? `${code.branch ?? '(detached)'} @ ${short(code.commit)}${code.dirty ? ' with uncommitted changes' : ''}` : 'not recorded'}
- **Next action:** ${cell(r.nextAction)}

## Slices

| Slice | Title | Status | Evidence | Position |
| ----- | ----- | ------ | -------- | -------- |
${r.slices.map((s) => `| ${s.id} | ${cell(s.title)} | ${s.status}${s.heldFrom ? ` (from ${s.heldFrom})` : ''} | ${evidence(s)} | ${cell(s.position)} |`).join('\n') || '| — | — | — | — | — |'}

## Decisions

${list(r.decisions, (d) => `${d.at} · ${d.by.name}: ${cell(d.text)}${d.rationale ? ` — because ${cell(d.rationale)}` : ''}${d.rejected.length ? ` (rejected: ${d.rejected.map(cell).join('; ')})` : ''}`)}
## Human feedback

${list(r.feedback, (f) => `${f.at} · ${f.from}: ${cell(f.text)}`)}
## Questions

${list(r.questions, (q) => `${q.id}${q.blocking ? ' (blocking)' : ''}${q.sliceId ? ` [${q.sliceId}]` : ''}: ${cell(q.text)} → ${q.answer ? cell(q.answer) : 'OPEN'}`)}
## Blockers

${list(r.blockers, (b) => `${b.id}${b.sliceId ? ` [${b.sliceId}]` : ''}: ${cell(b.text)}${b.resolvedAt ? ` (resolved ${b.resolvedAt})` : ' (OPEN)'}`)}
## Risks

${list(r.risks, (k) => cell(k.text))}
## Instructions in force when written (references only)

${list(r.instructions, (i) => `${i.path} (sha256 ${short(i.sha256)})`)}
**TLS skills to load next:** ${r.skills.join(', ') || 'none recorded'}

## Transfer

${r.transfer ? `Prepared ${r.transfer.from} → ${r.transfer.to} at ${r.transfer.at} by ${r.transfer.by.name}${r.transfer.by.model ? ` (${r.transfer.by.model})` : ''}. Prepared is not sent: the handover happens only when this file is pushed.\n\nExcluded from transfer:\n\n${list(r.transfer.excluded, (x) => `${x.path} (${x.rule})`)}` : 'No handover prepared.\n'}
## Provenance (latest 10)

${list(r.provenance.slice(-10), (p) => `r${p.revision} ${p.at} · ${p.actor.type} ${p.actor.name}${p.actor.model ? ` (${p.actor.model})` : ''}: ${cell(p.change)}`)}
${BLOCK_OPEN}
${JSON.stringify(record, null, 2)}
\`\`\`
`;
}
