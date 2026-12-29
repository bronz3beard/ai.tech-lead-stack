/**
 * `tech-lead-stack continuity`: keeps one continuity record per work item in
 * your private handover repository (the "store"), so a fresh session, another
 * model, or an agent on another machine can resume from evidence instead of
 * conversation memory. The project repository is only ever read.
 *
 * It never sends anything anywhere: `prepare` writes the record into your local
 * clone of the store and prints the commands for you to review and push.
 * Guide: docs/handovers.md. Skills: project-status, project-resume,
 * handover-prepare, handover-resume.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

import {
  type Actor,
  type CodeState,
  type ContinuityRecord,
  ID_PATTERN,
  PROJECT_KEY_PATTERN,
  RECORD_SCHEMA,
  SLICE_STATUSES,
  type SliceStatus,
  compareRecords,
  deriveStatus,
  parseRecord,
  renderRecord,
  transitionSlice,
  validateRecord,
  withRevision,
} from './continuity-record.js';
import {
  ContinuityError,
  EXIT,
  assertEvidenceCommand,
  type Git,
  type GitExec,
  commitExists,
  defaultGitExec,
  fileSha256,
  isAncestor,
  makeGit,
  projectKeyFromRemote,
  projectRoot,
  readCodeState,
  readInstructionRefs,
  readSnapshot,
  resolveStore,
  scanFiles,
  storeBehind,
  sha256Of,
} from './continuity-git.js';
import { findSecrets } from '../lib/secret-lines.js';

export const CONTINUITY_USAGE = `Usage: tech-lead-stack continuity <command> [options]

Run inside the project's git repository. The record lives in your handover
store: a separate private git repository, given by --store or the
TLS_HANDOVER_STORE setting. The project repository is only read.

  status      --item <id> [--json]       Report the record against the code now.
  init        --item <id> --title <t> --goal <g> [--url <https-url>]
  slice       --item <id> --slice <id> --title <t> [--depends <a,b>]
  transition  --item <id> --slice <id> --to <status> [--position <t>] [--reason <t>]
              statuses: ${SLICE_STATUSES.join(', ')}
  evidence    --item <id> --slice <id> -- <command> [args]
              Runs the command in the project and records its exit code.
  note        --item <id> --kind <kind> --text <t>
              kinds: decision [--rationale <t>] [--rejected <t>]...,
              feedback [--author <name>], question [--blocking] [--slice <id>],
              answer --question <id>, blocker [--slice <id>], unblock --blocker <id>,
              risk, goal, milestone, next, skill
  plan        --item <id> --path <file> --version <v>   (human only)
  prepare     --item <id> --from <local|cloud> --to <local|cloud>
              Writes the handover into your store clone. Sends nothing.
  receive     --item <id> [--file <incoming.md> [--accept]]
              Checks a record against this repository; with --file, compares
              it with the store's copy first. Exit 3 = stale, 4 = conflict,
              5 = discrepancies to resolve before continuing.
  snapshot    Print the project's git state as JSON.
  scan        List changed files that must not leave this machine.
  validate    --file <path>              Check a record file.

Every command that writes needs --actor <human|agent> --name <name>, and
--model <id> for an agent. Optional: --project <owner/repo> when the project
has no origin remote.`;

const OPTIONS = {
  store: { type: 'string' },
  item: { type: 'string' },
  project: { type: 'string' },
  title: { type: 'string' },
  goal: { type: 'string' },
  url: { type: 'string' },
  slice: { type: 'string' },
  depends: { type: 'string' },
  to: { type: 'string' },
  from: { type: 'string' },
  position: { type: 'string' },
  reason: { type: 'string' },
  kind: { type: 'string' },
  text: { type: 'string' },
  rationale: { type: 'string' },
  rejected: { type: 'string', multiple: true },
  author: { type: 'string' },
  blocking: { type: 'boolean' },
  question: { type: 'string' },
  blocker: { type: 'string' },
  path: { type: 'string' },
  version: { type: 'string' },
  file: { type: 'string' },
  accept: { type: 'boolean' },
  actor: { type: 'string' },
  name: { type: 'string' },
  model: { type: 'string' },
  json: { type: 'boolean' },
} as const;

type Values = ReturnType<
  typeof parseArgs<{ options: typeof OPTIONS }>
>['values'];

export interface ContinuityRunInput {
  args: string[];
  env: NodeJS.ProcessEnv;
  cwd: string;
  now?: () => Date;
  out?: (text: string) => void;
  err?: (text: string) => void;
  gitExec?: GitExec;
}

interface Context {
  values: Values;
  positionals: string[];
  env: NodeJS.ProcessEnv;
  git: Git;
  root: string;
  at: string;
  out: (text: string) => void;
  err: (text: string) => void;
}

interface ItemContext extends Context {
  store: string;
  key: string;
  remote: string | null;
  recordPath: string;
}

function required(values: Values, name: keyof Values): string {
  const value = values[name];
  if (typeof value !== 'string' || value.trim() === '') {
    throw new ContinuityError(`--${String(name)} is required`, EXIT.usage);
  }
  return value.trim();
}

function actorFrom(values: Values): Actor {
  const type = required(values, 'actor');
  if (type !== 'human' && type !== 'agent') {
    throw new ContinuityError('--actor must be human or agent', EXIT.usage);
  }
  const model = values.model?.trim() || null;
  if (type === 'agent' && !model) {
    throw new ContinuityError('an agent must give --model', EXIT.usage);
  }
  return { type, name: required(values, 'name'), model };
}

function itemContext(ctx: Context): ItemContext {
  const item = required(ctx.values, 'item');
  if (!ID_PATTERN.test(item)) {
    throw new ContinuityError(
      '--item must be letters, digits, ".", "_" or "-" (max 64)',
      EXIT.usage
    );
  }
  const storeDir = ctx.values.store ?? ctx.env.TLS_HANDOVER_STORE;
  if (!storeDir) {
    throw new ContinuityError(
      'no handover store: pass --store <path> or set TLS_HANDOVER_STORE to your local clone of the handover repository (setup: the handovers-guide skill, which an agent loads with get_skills)',
      EXIT.usage
    );
  }
  const store = resolveStore(ctx.git, { storeDir, projectRoot: ctx.root });
  const snapshotRemote = readSnapshot(ctx.git, ctx.root).remote;
  const key =
    ctx.values.project ??
    (snapshotRemote && projectKeyFromRemote(snapshotRemote));
  if (!key || !PROJECT_KEY_PATTERN.test(key)) {
    throw new ContinuityError(
      'cannot tell the project: pass --project <owner/repo>',
      EXIT.usage
    );
  }
  const recordPath = path.join(store, ...key.split('/'), `${item}.md`);
  if (!recordPath.startsWith(store + path.sep)) {
    throw new ContinuityError('the record path escapes the store', EXIT.usage);
  }
  return { ...ctx, store, key, remote: snapshotRemote, recordPath };
}

function readRecordFile(file: string): ContinuityRecord {
  const parsed = parseRecord(fs.readFileSync(file, 'utf8'));
  if (!parsed.ok) {
    throw new ContinuityError(
      `${file} is not a valid record:\n- ${parsed.errors.join('\n- ')}`
    );
  }
  return parsed.record;
}

function loadRecord(ctx: ItemContext): ContinuityRecord {
  if (!fs.existsSync(ctx.recordPath)) {
    throw new ContinuityError(
      `no record at ${ctx.recordPath}: run "continuity init" first`
    );
  }
  return readRecordFile(ctx.recordPath);
}

/**
 * The only write in this CLI. Re-validates, refuses secret-looking content, and
 * refuses to replace a file whose revision is not the one this run started
 * from, so an older state can never overwrite a newer one.
 */
function writeRecord(
  ctx: ItemContext,
  input: { record: ContinuityRecord; baseRevision: number | null }
): void {
  const sync = storeBehind(ctx.git, ctx.store);
  if (sync && sync.behind > 0) {
    throw new ContinuityError(
      `your handover store is ${sync.behind} commit(s) behind ${sync.upstream}, so this record may be out of date: run git -C "${ctx.store}" pull --ff-only, then try again`,
      EXIT.stale
    );
  }
  const valid = validateRecord(input.record);
  if (!valid.ok)
    throw new ContinuityError(
      `refusing to write an invalid record:\n- ${valid.errors.join('\n- ')}`
    );
  const rendered = renderRecord(valid.record);
  const secrets = findSecrets(rendered);
  if (secrets.length > 0) {
    throw new ContinuityError(
      `refusing to write: the record contains secret-looking text (${secrets.map((s) => s.rule).join(', ')}). Remove it and try again.`
    );
  }
  const onDisk = fs.existsSync(ctx.recordPath)
    ? readRecordFile(ctx.recordPath).revision
    : null;
  if (onDisk !== input.baseRevision) {
    throw new ContinuityError(
      `the record changed underneath this run (on disk: ${onDisk ?? 'none'}, expected: ${input.baseRevision ?? 'none'}); re-read it and try again`,
      EXIT.conflict
    );
  }
  fs.mkdirSync(path.dirname(ctx.recordPath), { recursive: true });
  const temp = `${ctx.recordPath}.${process.pid}.tmp`;
  fs.writeFileSync(temp, rendered);
  fs.renameSync(temp, ctx.recordPath);
}

function save(
  ctx: ItemContext,
  input: { before: ContinuityRecord; after: ContinuityRecord }
): number {
  writeRecord(ctx, {
    record: input.after,
    baseRevision: input.before.revision,
  });
  ctx.out(`Saved ${ctx.recordPath} at revision ${input.after.revision}.`);
  return EXIT.ok;
}

function cmdInit(ctx: Context): number {
  const item = itemContext(ctx);
  if (fs.existsSync(item.recordPath)) {
    throw new ContinuityError(`a record already exists at ${item.recordPath}`);
  }
  const actor = actorFrom(ctx.values);
  const record: ContinuityRecord = {
    schema: RECORD_SCHEMA,
    workItem: {
      id: required(ctx.values, 'item'),
      title: required(ctx.values, 'title'),
      url: ctx.values.url ?? null,
    },
    project: { key: item.key, remote: item.remote },
    goal: required(ctx.values, 'goal'),
    milestone: null,
    plan: null,
    revision: 1,
    parentRevision: 0,
    updatedAt: ctx.at,
    basedOn: readCodeState(ctx.git, ctx.root),
    slices: [],
    decisions: [],
    feedback: [],
    questions: [],
    blockers: [],
    risks: [],
    nextAction: null,
    instructions: readInstructionRefs(ctx.root),
    skills: [],
    transfer: null,
    provenance: [{ revision: 1, at: ctx.at, actor, change: 'record created' }],
  };
  writeRecord(item, { record, baseRevision: null });
  ctx.out(`Created ${item.recordPath}.`);
  return EXIT.ok;
}

function cmdSlice(ctx: Context): number {
  const item = itemContext(ctx);
  const before = loadRecord(item);
  const id = required(ctx.values, 'slice');
  if (before.slices.some((s) => s.id === id))
    throw new ContinuityError(`slice ${id} already exists`);
  const dependsOn = (ctx.values.depends ?? '')
    .split(',')
    .map((d) => d.trim())
    .filter(Boolean);
  const after = withRevision(
    {
      ...before,
      slices: [
        ...before.slices,
        {
          id,
          title: required(ctx.values, 'title'),
          status: 'planned',
          heldFrom: null,
          dependsOn,
          position: null,
          evidence: [],
        },
      ],
    },
    { actor: actorFrom(ctx.values), at: ctx.at, change: `slice ${id} added` }
  );
  return save(item, { before, after });
}

function cmdTransition(ctx: Context): number {
  const item = itemContext(ctx);
  const before = loadRecord(item);
  const to = required(ctx.values, 'to') as SliceStatus;
  if (!SLICE_STATUSES.includes(to)) {
    throw new ContinuityError(
      `--to must be one of: ${SLICE_STATUSES.join(', ')}`,
      EXIT.usage
    );
  }
  const result = transitionSlice({
    record: before,
    sliceId: required(ctx.values, 'slice'),
    to,
    actor: actorFrom(ctx.values),
    code: readCodeState(ctx.git, ctx.root),
    at: ctx.at,
    position: ctx.values.position,
    reason: ctx.values.reason,
  });
  if (!result.ok) throw new ContinuityError(`refused: ${result.error}`);
  return save(item, { before, after: result.record });
}

const quote = (arg: string) =>
  /^[\w./:=@%+-]+$/.test(arg) ? arg : JSON.stringify(arg);

function cmdEvidence(ctx: Context): number {
  const item = itemContext(ctx);
  const before = loadRecord(item);
  const sliceId = required(ctx.values, 'slice');
  if (!before.slices.some((s) => s.id === sliceId))
    throw new ContinuityError(`no slice ${sliceId}`);
  const [command, ...args] = ctx.positionals;
  if (!command)
    throw new ContinuityError(
      'give the command after --, e.g. -- npm test',
      EXIT.usage
    );
  assertEvidenceCommand([command, ...args]);
  const actor = actorFrom(ctx.values);
  const codeBefore = readCodeState(ctx.git, ctx.root);
  const run = spawnSync(command, args, {
    cwd: ctx.root,
    shell: false,
    maxBuffer: 256 * 1024 * 1024,
  });
  if (run.error)
    throw new ContinuityError(`could not run ${command}: ${run.error.message}`);
  const output = Buffer.concat([
    run.stdout ?? Buffer.alloc(0),
    run.stderr ?? Buffer.alloc(0),
  ]);
  ctx.out(output.toString('utf8'));
  const codeAfter = readCodeState(ctx.git, ctx.root);
  if (
    codeAfter.fingerprint !== codeBefore.fingerprint ||
    codeAfter.commit !== codeBefore.commit
  ) {
    throw new ContinuityError(
      'the command changed the code while it ran, so its result describes no single state: nothing recorded. Re-run it.'
    );
  }
  const exitCode = run.status ?? 1;
  const evidence = {
    command: [command, ...args].map(quote).join(' ').slice(0, 500),
    exitCode,
    at: ctx.at,
    code: codeBefore,
    outputSha256: sha256Of(output),
    by: actor,
  };
  const after = withRevision(
    {
      ...before,
      slices: before.slices.map((s) =>
        s.id === sliceId ? { ...s, evidence: [...s.evidence, evidence] } : s
      ),
    },
    {
      actor,
      at: ctx.at,
      change: `${sliceId}: evidence "${evidence.command}" exit ${exitCode}`,
    }
  );
  save(item, { before, after });
  return exitCode === 0 ? EXIT.ok : EXIT.failed;
}

function applyNote(
  ctx: Context,
  record: ContinuityRecord,
  actor: Actor
): ContinuityRecord {
  const kind = required(ctx.values, 'kind');
  const at = ctx.at;
  const sliceId = ctx.values.slice ?? null;
  if (sliceId && !record.slices.some((s) => s.id === sliceId))
    throw new ContinuityError(`no slice ${sliceId}`);
  switch (kind) {
    case 'decision':
      return {
        ...record,
        decisions: [
          ...record.decisions,
          {
            at,
            by: actor,
            text: required(ctx.values, 'text'),
            rationale: ctx.values.rationale ?? null,
            rejected: ctx.values.rejected ?? [],
          },
        ],
      };
    case 'feedback':
      return {
        ...record,
        feedback: [
          ...record.feedback,
          {
            at,
            from: ctx.values.author ?? actor.name,
            text: required(ctx.values, 'text'),
          },
        ],
      };
    case 'question':
      return {
        ...record,
        questions: [
          ...record.questions,
          {
            id: `Q${record.questions.length + 1}`,
            at,
            text: required(ctx.values, 'text'),
            blocking: Boolean(ctx.values.blocking),
            sliceId,
            answer: null,
          },
        ],
      };
    case 'answer': {
      const id = required(ctx.values, 'question');
      if (!record.questions.some((q) => q.id === id && q.answer === null))
        throw new ContinuityError(`no open question ${id}`);
      return {
        ...record,
        questions: record.questions.map((q) =>
          q.id === id ? { ...q, answer: required(ctx.values, 'text') } : q
        ),
      };
    }
    case 'blocker':
      return {
        ...record,
        blockers: [
          ...record.blockers,
          {
            id: `B${record.blockers.length + 1}`,
            at,
            text: required(ctx.values, 'text'),
            sliceId,
            resolvedAt: null,
          },
        ],
      };
    case 'unblock': {
      const id = required(ctx.values, 'blocker');
      if (!record.blockers.some((b) => b.id === id && b.resolvedAt === null))
        throw new ContinuityError(`no open blocker ${id}`);
      return {
        ...record,
        blockers: record.blockers.map((b) =>
          b.id === id ? { ...b, resolvedAt: at } : b
        ),
      };
    }
    case 'risk':
      return {
        ...record,
        risks: [...record.risks, { at, text: required(ctx.values, 'text') }],
      };
    case 'goal':
      return { ...record, goal: required(ctx.values, 'text') };
    case 'milestone':
      return { ...record, milestone: required(ctx.values, 'text') };
    case 'next':
      return { ...record, nextAction: required(ctx.values, 'text') };
    case 'skill': {
      const skill = required(ctx.values, 'text');
      return {
        ...record,
        skills: record.skills.includes(skill)
          ? record.skills
          : [...record.skills, skill],
      };
    }
    default:
      throw new ContinuityError(`unknown --kind ${kind}`, EXIT.usage);
  }
}

function cmdNote(ctx: Context): number {
  const item = itemContext(ctx);
  const before = loadRecord(item);
  const actor = actorFrom(ctx.values);
  const changed = applyNote(ctx, before, actor);
  const after = withRevision(changed, {
    actor,
    at: ctx.at,
    change: `note: ${required(ctx.values, 'kind')}`,
  });
  return save(item, { before, after });
}

function cmdPlan(ctx: Context): number {
  const item = itemContext(ctx);
  const before = loadRecord(item);
  const actor = actorFrom(ctx.values);
  if (actor.type !== 'human')
    throw new ContinuityError('only a human can record plan approval');
  const relative = required(ctx.values, 'path');
  const full = path.resolve(ctx.root, relative);
  if (!full.startsWith(ctx.root + path.sep) || !fs.existsSync(full)) {
    throw new ContinuityError(`${relative} is not a file inside the project`);
  }
  const version = required(ctx.values, 'version');
  const plan = {
    path: path.relative(ctx.root, full),
    sha256: fileSha256(full),
    version,
    approvedBy: actor.name,
    approvedAt: ctx.at,
  };
  const after = withRevision(
    { ...before, plan },
    { actor, at: ctx.at, change: `plan ${version} approved` }
  );
  return save(item, { before, after });
}

function changedFiles(ctx: Context): string[] {
  const snap = readSnapshot(ctx.git, ctx.root);
  return [...snap.staged, ...snap.unstaged, ...snap.untracked];
}

function cmdScan(ctx: Context): number {
  const findings = scanFiles({ root: ctx.root, files: changedFiles(ctx) });
  if (ctx.values.json) {
    ctx.out(JSON.stringify(findings, null, 2));
  } else {
    ctx.out(
      findings.length === 0
        ? 'No changed file looks sensitive.'
        : findings
            .map((f) => `${f.path}${f.line ? `:${f.line}` : ''} (${f.rule})`)
            .join('\n')
    );
  }
  return EXIT.ok;
}

function cmdPrepare(ctx: Context): number {
  const item = itemContext(ctx);
  const before = loadRecord(item);
  const actor = actorFrom(ctx.values);
  const from = required(ctx.values, 'from');
  const to = required(ctx.values, 'to');
  if (![from, to].every((e) => e === 'local' || e === 'cloud')) {
    throw new ContinuityError(
      '--from and --to must be local or cloud',
      EXIT.usage
    );
  }
  const gaps = [
    ...(before.nextAction
      ? []
      : ['record the exact next action (note --kind next)']),
    ...before.slices
      .filter((s) => s.status === 'in-progress' && !s.position)
      .map((s) => `record where ${s.id} stands (transition --position)`),
  ];
  if (gaps.length > 0)
    throw new ContinuityError(
      `not ready to hand over:\n- ${gaps.join('\n- ')}`
    );

  const snap = readSnapshot(ctx.git, ctx.root);
  const excluded = scanFiles({
    root: ctx.root,
    files: [...snap.staged, ...snap.unstaged, ...snap.untracked],
  })
    .map((f) => ({ path: f.path, rule: f.rule }))
    .filter(
      (f, i, all) =>
        all.findIndex((o) => o.path === f.path && o.rule === f.rule) === i
    );
  const transfer = {
    status: 'prepared' as const,
    from: from as 'local' | 'cloud',
    to: to as 'local' | 'cloud',
    at: ctx.at,
    by: actor,
    basedOn: snap.code,
    excluded,
  };
  const after = withRevision(
    {
      ...before,
      basedOn: snap.code,
      instructions: readInstructionRefs(ctx.root),
      transfer,
    },
    { actor, at: ctx.at, change: `handover prepared ${from} -> ${to}` }
  );
  writeRecord(item, { record: after, baseRevision: before.revision });
  ctx.out(transferReview({ item, record: after, snap }));
  return EXIT.ok;
}

function transferReview(input: {
  item: ItemContext;
  record: ContinuityRecord;
  snap: ReturnType<typeof readSnapshot>;
}): string {
  const { item, record, snap } = input;
  const relative = path.relative(item.store, item.recordPath);
  const uncommitted = [
    ...new Set([...snap.staged, ...snap.unstaged, ...snap.untracked]),
  ];
  const t = record.transfer;
  const lines = [
    `# Transfer review: ${record.workItem.id} (revision ${record.revision}, ${t?.from} -> ${t?.to})`,
    '',
    'Nothing has been sent. The handover happens only when you push the store.',
    '',
    `- Record: ${item.recordPath}`,
    `- Code: ${snap.code.branch ?? '(detached)'} @ ${snap.code.commit.slice(0, 12)}${snap.upstream ? ` (upstream ${snap.upstream}: ${snap.ahead} ahead, ${snap.behind} behind)` : ' (no upstream)'}`,
    `- Next action: ${record.nextAction}`,
    '',
    '## What the receiver will NOT see',
    '',
    uncommitted.length === 0
      ? '- No uncommitted changes.'
      : `- ${uncommitted.length} uncommitted file(s) stay on this machine unless you commit and push them in the project repository first:\n${uncommitted.map((f) => `  - ${f}`).join('\n')}`,
    !snap.upstream || (snap.ahead ?? 0) > 0
      ? `- Commits not on the remote: push ${snap.code.branch ?? 'the branch'} in the project repository if the receiver must continue from them.`
      : '- Every commit is on the remote.',
    '- Ignored files (for example .env) never travel with git. Do not copy them by hand.',
    '',
    '## Sensitive files: never commit, push or copy these',
    '',
    t && t.excluded.length > 0
      ? t.excluded.map((x) => `- ${x.path} (${x.rule})`).join('\n')
      : '- None found among changed files.',
    '',
    '## To send it (you run these; agents never push)',
    '',
    '```bash',
    `git -C "${item.store}" add "${relative}"`,
    `git -C "${item.store}" commit -m "handover(${record.workItem.id}): r${record.revision} ${t?.from} -> ${t?.to}"`,
    `git -C "${item.store}" push`,
    '```',
    '',
    'The receiving agent then pulls the store, loads the handover-resume skill with get_skills, and follows it.',
  ];
  return lines.join('\n');
}

interface Check {
  material: string[];
  warnings: string[];
  reverify: string[];
}

/** Compares a record with this repository. Material problems stop the resume. */
function checkAgainstRepo(ctx: ItemContext, record: ContinuityRecord): Check {
  const material: string[] = [];
  const warnings: string[] = [];
  const code: CodeState = readCodeState(ctx.git, ctx.root);
  if (record.project.key !== ctx.key) {
    material.push(
      `the record is for ${record.project.key}, this repository is ${ctx.key}`
    );
  }
  const base = record.basedOn;
  if (base) {
    if (!commitExists(ctx.git, { root: ctx.root, commit: base.commit })) {
      material.push(
        `commit ${base.commit.slice(0, 12)} (${base.branch ?? 'detached'}) is not in this repository: fetch that branch first`
      );
    } else if (base.commit !== code.commit) {
      if (
        isAncestor(ctx.git, {
          root: ctx.root,
          ancestor: base.commit,
          descendant: code.commit,
        })
      ) {
        warnings.push(
          `this repository has commits after the record's base ${base.commit.slice(0, 12)}: check they are expected`
        );
      } else {
        material.push(
          `HEAD ${code.commit.slice(0, 12)} does not contain the record's base ${base.commit.slice(0, 12)}: check out ${base.branch ?? 'that commit'}`
        );
      }
    }
    if (base.dirty && base.fingerprint !== code.fingerprint) {
      material.push(
        'the sender had uncommitted changes that are not in this repository: ask for them to be committed and pushed, or confirm they can be dropped'
      );
    }
    if (base.branch && code.branch && base.branch !== code.branch) {
      warnings.push(
        `the record was written on ${base.branch}; this checkout is on ${code.branch}`
      );
    }
  }
  if (code.dirty && code.fingerprint !== base?.fingerprint) {
    warnings.push(
      'this checkout has local changes the record does not describe'
    );
  }
  const sync = storeBehind(ctx.git, ctx.store);
  if (sync && sync.behind > 0) {
    warnings.push(
      `the handover store is ${sync.behind} commit(s) behind ${sync.upstream} as of its last fetch: pull it before relying on this record`
    );
  }
  const local = new Map(
    readInstructionRefs(ctx.root).map((i) => [i.path, i.sha256])
  );
  for (const ref of record.instructions) {
    const now = local.get(ref.path);
    if (now === undefined)
      warnings.push(`instruction file ${ref.path} is missing here`);
    else if (now !== ref.sha256)
      warnings.push(
        `instruction file ${ref.path} differs from the sender's: this environment's version applies`
      );
  }
  const reverify = deriveStatus({ record, code })
    .slices.filter((s) => s.status === 'verified' && s.evidence !== 'current')
    .map((s) => s.id);
  return { material, warnings, reverify };
}

/** Says so when the record is not the one of `--item`. */
function isForOtherItem(ctx: Context, record: ContinuityRecord): boolean {
  const { id } = record.workItem;
  if (id === ctx.values.item) return false;
  ctx.out(
    `The record is for ${id}, not for ${ctx.values.item}.\nStop: a human must decide which record is right. Nothing was written.`
  );
  return true;
}

function cmdReceive(ctx: Context): number {
  const item = itemContext(ctx);
  const current = fs.existsSync(item.recordPath)
    ? readRecordFile(item.recordPath)
    : null;
  let record = current;
  let acceptable = false;
  let verdictLine = "Checking the store's record.";
  if (ctx.values.file) {
    const incoming = readRecordFile(path.resolve(ctx.values.file));
    if (isForOtherItem(ctx, incoming)) return EXIT.conflict;
    const verdict = compareRecords({ current, incoming });
    acceptable = verdict.kind === 'fresh' || verdict.kind === 'new';
    verdictLine = `Incoming record: ${verdict.kind} (${verdict.detail}).`;
    if (verdict.kind === 'stale') {
      ctx.out(
        `${verdictLine}\nRefused: the store already has newer state. Nothing was written.`
      );
      return EXIT.stale;
    }
    if (verdict.kind === 'conflict' || verdict.kind === 'mismatch') {
      ctx.out(
        `${verdictLine}\nStop: a human must decide which record is right. Nothing was written.`
      );
      return EXIT.conflict;
    }
    record = incoming;
  }
  if (!record) throw new ContinuityError(`no record at ${item.recordPath}`);
  if (isForOtherItem(ctx, record)) return EXIT.conflict;
  const check = checkAgainstRepo(item, record);
  const lines = [
    verdictLine,
    check.material.length > 0
      ? `Discrepancies (stop and resolve with a human):\n- ${check.material.join('\n- ')}`
      : 'No material discrepancies.',
    check.warnings.length > 0
      ? `Warnings:\n- ${check.warnings.join('\n- ')}`
      : 'No warnings.',
    check.reverify.length > 0
      ? `Re-run evidence before relying on: ${check.reverify.join(', ')}`
      : 'All verified slices have evidence for this code.',
  ];
  ctx.out(lines.join('\n'));
  if (check.material.length > 0) return EXIT.discrepancy;
  if (acceptable && ctx.values.accept) {
    const accepted = withRevision(record, {
      actor: actorFrom(ctx.values),
      at: ctx.at,
      change: 'handover received and accepted',
    });
    writeRecord(item, {
      record: accepted,
      baseRevision: current?.revision ?? null,
    });
    ctx.out(
      `Accepted into ${item.recordPath} at revision ${accepted.revision}.`
    );
  } else if (acceptable) {
    ctx.out(
      'Nothing written. Run again with --accept to write it into the store.'
    );
  }
  return EXIT.ok;
}

function cmdStatus(ctx: Context): number {
  const item = itemContext(ctx);
  const record = loadRecord(item);
  const report = deriveStatus({
    record,
    code: readCodeState(ctx.git, ctx.root),
  });
  const check = checkAgainstRepo(item, record);
  if (ctx.values.json) {
    ctx.out(
      JSON.stringify(
        {
          ...report,
          discrepancies: check.material,
          repoWarnings: check.warnings,
        },
        null,
        2
      )
    );
    return EXIT.ok;
  }
  const r = report;
  ctx.out(
    [
      `# Status: ${r.workItem.id} — ${r.workItem.title} (revision ${r.revision}, ${r.updatedAt})`,
      `Goal: ${r.goal}`,
      `Milestone: ${r.milestone ?? 'not recorded'}`,
      `Plan: ${r.plan ? `${r.plan.path} @ ${r.plan.version}` : 'not recorded'}`,
      '',
      ...r.slices.map(
        (s) =>
          `- ${s.id} ${s.status} · evidence ${s.evidence}${s.position ? ` · at: ${s.position}` : ''} — ${s.title}`
      ),
      '',
      `Remaining: ${r.remaining.join(', ') || 'none'}`,
      `Open questions: ${r.openQuestions.map((q) => `${q.id}${q.blocking ? ' (blocking)' : ''}: ${q.text}`).join('; ') || 'none'}`,
      `Open blockers: ${r.openBlockers.map((b) => `${b.id}: ${b.text}`).join('; ') || 'none'}`,
      `Next slice: ${r.nextSlice ? `${r.nextSlice.id} (${r.nextSlice.status})${r.nextSlice.position ? ` at: ${r.nextSlice.position}` : ''}` : 'none eligible'}`,
      `Next action: ${r.nextAction ?? 'not recorded'}`,
      `Can resume: ${r.canResume && check.material.length === 0 ? 'yes' : 'no'} · Ready for handover: ${r.readyForHandover ? 'yes' : 'no'}`,
      ...[
        ...check.material.map((m) => `DISCREPANCY: ${m}`),
        ...r.warnings,
        ...check.warnings,
      ].map((w) => `! ${w}`),
    ].join('\n')
  );
  return EXIT.ok;
}

function cmdValidate(ctx: Context): number {
  const file = path.resolve(ctx.root, required(ctx.values, 'file'));
  const parsed = parseRecord(fs.readFileSync(file, 'utf8'));
  ctx.out(
    parsed.ok
      ? `${file}: valid (revision ${parsed.record.revision}).`
      : `${file}: invalid\n- ${parsed.errors.join('\n- ')}`
  );
  return parsed.ok ? EXIT.ok : EXIT.failed;
}

function cmdSnapshot(ctx: Context): number {
  ctx.out(JSON.stringify(readSnapshot(ctx.git, ctx.root), null, 2));
  return EXIT.ok;
}

const COMMANDS: Record<string, (ctx: Context) => number> = {
  status: cmdStatus,
  init: cmdInit,
  slice: cmdSlice,
  transition: cmdTransition,
  evidence: cmdEvidence,
  note: cmdNote,
  plan: cmdPlan,
  prepare: cmdPrepare,
  receive: cmdReceive,
  snapshot: cmdSnapshot,
  scan: cmdScan,
  validate: cmdValidate,
};

export function runContinuity(input: ContinuityRunInput): number {
  const out =
    input.out ?? ((text: string) => process.stdout.write(`${text}\n`));
  const err =
    input.err ?? ((text: string) => process.stderr.write(`${text}\n`));
  const [command, ...rest] = input.args;
  if (!command || ['help', '--help', '-h'].includes(command)) {
    out(CONTINUITY_USAGE);
    return command ? EXIT.ok : EXIT.usage;
  }
  const handler = COMMANDS[command];
  if (!handler) {
    err(`Unknown continuity command "${command}".\n\n${CONTINUITY_USAGE}`);
    return EXIT.usage;
  }
  try {
    const { values, positionals } = parseArgs({
      args: rest,
      options: OPTIONS,
      allowPositionals: command === 'evidence',
      strict: true,
    });
    const git = makeGit(input.gitExec ?? defaultGitExec);
    return handler({
      values,
      positionals,
      env: input.env,
      git,
      root: projectRoot(git, input.cwd),
      at: (input.now?.() ?? new Date()).toISOString(),
      out,
      err,
    });
  } catch (error) {
    if (error instanceof ContinuityError) {
      err(error.message);
      return error.exitCode;
    }
    if (
      error instanceof Error &&
      'code' in error &&
      String(error.code).startsWith('ERR_PARSE_ARGS')
    ) {
      err(`${error.message}\n\n${CONTINUITY_USAGE}`);
      return EXIT.usage;
    }
    throw error;
  }
}
