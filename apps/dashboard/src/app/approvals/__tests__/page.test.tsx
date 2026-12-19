/** @jest-environment node */
jest.mock('next-auth', () => ({ __esModule: true, default: jest.fn(), getServerSession: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));
jest.mock('../ApproveButton', () => ({ __esModule: true, default: () => null }));
jest.mock('@zenithfoundry/tech-lead-stack/db', () => ({
  prisma: { project: { findMany: jest.fn() }, reviewApproval: { findUnique: jest.fn() } },
}));

import { getServerSession } from 'next-auth';
import { renderToStaticMarkup } from 'react-dom/server';
import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import ApprovalsPage from '../page';

const db = prisma as unknown as { project: { findMany: jest.Mock }; reviewApproval: { findUnique: jest.Mock } };
const SHA = 'e'.repeat(40);

// Resolve the async server components by hand, as the App Router would.
async function html(params: Record<string, string>): Promise<string> {
  const page = await ApprovalsPage({ searchParams: Promise.resolve(params) });
  const body = page.props.children[1];
  const resolved = typeof body.type === 'function' && body.type.constructor.name === 'AsyncFunction' ? await body.type(body.props) : body;
  return renderToStaticMarkup(resolved);
}

beforeEach(() => {
  jest.clearAllMocks();
  (getServerSession as jest.Mock).mockResolvedValue({ user: { id: 'me', role: 'DEVELOPER', email: 'me@example.com' } });
  db.project.findMany.mockResolvedValue([{ id: 'p1', name: 'Alpha', githubFullName: 'acme/alpha' }]);
  db.reviewApproval.findUnique.mockResolvedValue(null);
});

describe('/approvals', () => {
  it('rejects a link without a full commit id', async () => {
    expect(await html({ project: 'Alpha', commit: 'main' })).toContain('no valid project and commit');
  });

  it('asks a signed-out visitor to sign in first', async () => {
    (getServerSession as jest.Mock).mockResolvedValue(null);

    expect(await html({ project: 'Alpha', commit: SHA })).toContain('then open this link again');
    expect(db.project.findMany).not.toHaveBeenCalled();
  });

  it('hides projects the person cannot access', async () => {
    expect(await html({ project: 'Secret', commit: SHA })).toContain('Project not found');
  });

  it('shows the exact commit, linked on GitHub, with what approving allows', async () => {
    const out = await html({ project: 'Alpha', commit: SHA });

    expect(out).toContain(`https://github.com/acme/alpha/commit/${SHA}`);
    expect(out).toContain('Any new commit needs a new approval');
  });

  it('shows an existing approval instead of the button', async () => {
    db.reviewApproval.findUnique.mockResolvedValue({ createdAt: new Date('2026-12-19T10:00:00Z'), approvedBy: { name: 'Ada', email: null } });

    expect(await html({ project: 'Alpha', commit: SHA })).toContain('Already approved by Ada');
  });
});
