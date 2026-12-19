/** @jest-environment node */
import {
  type Actor,
  type CodeState,
  type ContinuityRecord,
  type Slice,
  PROJECT_KEY_PATTERN,
  compareRecords,
  nextEligibleSlice,
  parseRecord,
  renderRecord,
  transitionSlice,
  validateRecord,
  withRevision,
} from './continuity-record';

const HUMAN: Actor = { type: 'human', name: 'tech-lead', model: null };
const AGENT: Actor = {
  type: 'agent',
  name: 'claude-code',
  model: 'claude-opus-5-5',
};
const AT = '2026-12-02T09:00:00.000Z';
const CODE: CodeState = {
  branch: 'feat/x',
  commit: 'a'.repeat(40),
  fingerprint: 'b'.repeat(64),
  dirty: false,
};

function slice(id: string, overrides: Partial<Slice> = {}): Slice {
  return {
    id,
    title: `Slice ${id}`,
    status: 'planned',
    heldFrom: null,
    dependsOn: [],
    position: null,
    evidence: [],
    ...overrides,
  };
}

function record(slices: Slice[] = [slice('S1')]): ContinuityRecord {
  return {
    schema: 'tls-continuity/1',
    workItem: { id: 'CU-1', title: 'Checkout', url: null },
    project: { key: 'acme/shop', remote: null },
    goal: 'Ship checkout',
    milestone: null,
    plan: null,
    revision: 1,
    parentRevision: 0,
    updatedAt: AT,
    basedOn: CODE,
    slices,
    decisions: [],
    feedback: [],
    questions: [],
    blockers: [],
    risks: [],
    nextAction: null,
    instructions: [],
    skills: [],
    transfer: null,
    provenance: [
      { revision: 1, at: AT, actor: HUMAN, change: 'record created' },
    ],
  };
}

function move(
  r: ContinuityRecord,
  input: {
    slice: string;
    to: Slice['status'];
    actor?: Actor;
    reason?: string;
    code?: CodeState;
  }
) {
  return transitionSlice({
    record: r,
    sliceId: input.slice,
    to: input.to,
    actor: input.actor ?? AGENT,
    code: input.code ?? CODE,
    at: AT,
    reason: input.reason,
  });
}

function passing(code: CodeState) {
  return {
    command: 'npm test',
    exitCode: 0,
    at: AT,
    code,
    outputSha256: 'c'.repeat(64),
    by: AGENT,
  };
}

describe('continuity record schema', () => {
  it('rejects a record that tries to carry permissions or instructions', () => {
    const result = validateRecord({ ...record(), permissions: { push: true } });
    expect(result.ok).toBe(false);
  });

  it('rejects a verified slice without passing evidence', () => {
    const result = validateRecord(
      record([slice('S1', { status: 'verified' })])
    );
    expect(result).toMatchObject({ ok: false });
  });

  it('round-trips through the rendered file', () => {
    const original = record([
      slice('S1', { position: 'half | done\nnext line' }),
    ]);
    const parsed = parseRecord(renderRecord(original));
    expect(parsed).toEqual({ ok: true, record: original });
  });

  it('rejects a revision that does not follow its parent', () => {
    expect(validateRecord({ ...record(), parentRevision: 3 }).ok).toBe(false);
  });

  it.each(['acme/..', '../shop', './shop', 'acme/.'])(
    'rejects the project key %s, which would file the record under another folder',
    (key) => {
      expect(PROJECT_KEY_PATTERN.test(key)).toBe(false);
    }
  );

  it.each(['acme/shop', 'acme/shop.web', 'my-org/app_v2'])(
    'accepts the project key %s',
    (key) => {
      expect(PROJECT_KEY_PATTERN.test(key)).toBe(true);
    }
  );
});

describe('slice transitions', () => {
  it('refuses to skip approval', () => {
    expect(move(record(), { slice: 'S1', to: 'in-progress' })).toMatchObject({
      ok: false,
    });
  });

  it('lets only a human approve a planned slice', () => {
    expect(
      move(record(), { slice: 'S1', to: 'approved', actor: AGENT })
    ).toEqual({ ok: false, error: 'only a human can approve a slice' });
    expect(
      move(record(), { slice: 'S1', to: 'approved', actor: HUMAN }).ok
    ).toBe(true);
  });

  it('refuses to start a slice whose dependencies are not verified', () => {
    const r = record([
      slice('S1', { status: 'approved' }),
      slice('S2', { status: 'approved', dependsOn: ['S1'] }),
    ]);
    expect(move(r, { slice: 'S2', to: 'in-progress' })).toMatchObject({
      ok: false,
    });
  });

  it('refuses verified when the evidence is for other code', () => {
    const other = { ...CODE, commit: 'd'.repeat(40) };
    const r = record([
      slice('S1', {
        status: 'completed-unverified',
        evidence: [passing(other)],
      }),
    ]);
    expect(move(r, { slice: 'S1', to: 'verified' })).toMatchObject({
      ok: false,
    });
    const current = record([
      slice('S1', {
        status: 'completed-unverified',
        evidence: [passing(CODE)],
      }),
    ]);
    expect(move(current, { slice: 'S1', to: 'verified' }).ok).toBe(true);
  });

  it('returns a blocked slice only to the status it was blocked from', () => {
    const blocked = move(record([slice('S1', { status: 'approved' })]), {
      slice: 'S1',
      to: 'blocked',
      reason: 'API down',
    });
    if (!blocked.ok) throw new Error(blocked.error);
    expect(blocked.record.blockers).toHaveLength(1);
    expect(
      move(blocked.record, { slice: 'S1', to: 'in-progress' })
    ).toMatchObject({ ok: false });
    const back = move(blocked.record, { slice: 'S1', to: 'approved' });
    if (!back.ok) throw new Error(back.error);
    expect(back.record.blockers[0].resolvedAt).toBe(AT);
  });

  it('keeps a slice awaiting a human until the question is answered', () => {
    const waiting = move(record([slice('S1', { status: 'approved' })]), {
      slice: 'S1',
      to: 'awaiting-human',
      reason: 'Which currency?',
    });
    if (!waiting.ok) throw new Error(waiting.error);
    expect(move(waiting.record, { slice: 'S1', to: 'approved' })).toMatchObject(
      { ok: false }
    );
    const answered = {
      ...waiting.record,
      questions: waiting.record.questions.map((q) => ({ ...q, answer: 'EUR' })),
    };
    expect(move(answered, { slice: 'S1', to: 'approved' }).ok).toBe(true);
  });

  it('records who moved the slice and moves the revision on by one', () => {
    const moved = move(record(), { slice: 'S1', to: 'approved', actor: HUMAN });
    if (!moved.ok) throw new Error(moved.error);
    expect(moved.record.revision).toBe(2);
    expect(moved.record.provenance.at(-1)).toMatchObject({
      revision: 2,
      actor: HUMAN,
      change: 'S1: planned -> approved',
    });
  });
});

describe('comparing records', () => {
  const base = record();
  const ahead = withRevision(base, {
    actor: AGENT,
    at: AT,
    change: 'next step',
  });

  it('treats an older record as stale', () => {
    expect(compareRecords({ current: ahead, incoming: base }).kind).toBe(
      'stale'
    );
  });

  it('accepts a record that descends from the current one', () => {
    expect(compareRecords({ current: base, incoming: ahead }).kind).toBe(
      'fresh'
    );
  });

  it('treats a fork as a conflict', () => {
    const fork = withRevision(base, {
      actor: HUMAN,
      at: AT,
      change: 'other step',
    });
    expect(compareRecords({ current: ahead, incoming: fork }).kind).toBe(
      'conflict'
    );
    const forkAhead = withRevision(fork, {
      actor: HUMAN,
      at: AT,
      change: 'more',
    });
    expect(compareRecords({ current: ahead, incoming: forkAhead }).kind).toBe(
      'conflict'
    );
  });

  it('refuses a record for another work item', () => {
    const other = { ...ahead, workItem: { ...ahead.workItem, id: 'CU-2' } };
    expect(compareRecords({ current: base, incoming: other }).kind).toBe(
      'mismatch'
    );
  });

  it('recognises an identical record and a first record', () => {
    expect(compareRecords({ current: base, incoming: base }).kind).toBe(
      'identical'
    );
    expect(compareRecords({ current: null, incoming: base }).kind).toBe('new');
  });
});

describe('next eligible slice', () => {
  it('continues in-progress work before starting approved work', () => {
    const r = record([
      slice('S1', { status: 'approved' }),
      slice('S2', { status: 'in-progress' }),
    ]);
    expect(nextEligibleSlice(r)?.id).toBe('S2');
  });

  it('skips slices with unverified dependencies or open blockers', () => {
    const r: ContinuityRecord = {
      ...record([
        slice('S1', { status: 'completed-unverified' }),
        slice('S2', { status: 'approved', dependsOn: ['S1'] }),
        slice('S3', { status: 'approved' }),
        slice('S4', { status: 'approved' }),
      ]),
      blockers: [
        {
          id: 'B1',
          at: AT,
          text: 'waiting on design',
          sliceId: 'S3',
          resolvedAt: null,
        },
      ],
    };
    expect(nextEligibleSlice(r)?.id).toBe('S4');
  });

  it('invents nothing when no slice qualifies', () => {
    expect(
      nextEligibleSlice(
        record([slice('S1', { status: 'verified', evidence: [passing(CODE)] })])
      )
    ).toBeNull();
  });
});
