/**
 * @jest-environment node
 */
jest.mock('@zenithfoundry/tech-lead-stack/db', () => ({ prisma: { project: { findMany: jest.fn() } } }));

import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import { approvalPurpose, approvePageUrl, CommitShaSchema, findAccessibleProject } from '../approvals';

const findMany = prisma.project.findMany as jest.Mock;
const me = { id: 'me', role: 'DEVELOPER', email: 'me@example.com' };
const project = (name: string, id = name) => ({ id, name, githubFullName: null });

beforeEach(() => jest.clearAllMocks());

describe('CommitShaSchema', () => {
  it.each([
    ['a SHA-1 id', 'a'.repeat(40), true],
    ['a SHA-256 id', 'b'.repeat(64), true],
    ['a short id', 'abc1234', false],
    ['uppercase', 'A'.repeat(40), false],
    ['a branch name', 'main', false],
  ])('%s → %s', (_label, value, ok) => {
    expect(CommitShaSchema.safeParse(value).success).toBe(ok);
  });
});

describe('approvalPurpose and approvePageUrl', () => {
  it('names the project and commit, so one answer approves one commit', () => {
    expect(approvalPurpose('p1', 'abc')).toBe('approve:p1:abc');
    expect(approvalPurpose('p1', 'abc')).not.toBe(approvalPurpose('p1', 'abd'));
  });

  it('builds the page address with the project and commit encoded', () => {
    expect(approvePageUrl({ origin: 'https://tls.example.com', project: 'My App', commit: 'abc' })).toBe(
      'https://tls.example.com/approvals?project=My+App&commit=abc'
    );
  });
});

describe('findAccessibleProject', () => {
  it('looks only among the projects this person can access', async () => {
    findMany.mockResolvedValue([]);

    expect(await findAccessibleProject(me, 'alpha')).toBeNull();
    expect(findMany.mock.calls[0][0].where).toHaveProperty('OR');
  });

  it('prefers the exact name', async () => {
    findMany.mockResolvedValue([project('Alpha', 'a1'), project('alpha', 'a2')]);

    expect(await findAccessibleProject(me, 'alpha')).toMatchObject({ id: 'a2' });
  });

  it('matches names the way usage events do when there is one match', async () => {
    findMany.mockResolvedValue([project('Alpha')]);

    expect(await findAccessibleProject(me, ' alpha ')).toMatchObject({ name: 'Alpha' });
  });

  it('refuses to guess between several matches', async () => {
    findMany.mockResolvedValue([project('Alpha', 'a1'), project('ALPHA', 'a2')]);

    expect(await findAccessibleProject(me, 'alpha')).toBeNull();
  });
});
