import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import { z } from 'zod';
import { getProjectAccessFilter } from '@/lib/access';

const RegisterProjectSchema = z.object({
  name: z.string().min(1),
  githubFullName: z.string().min(1), // e.g. "owner/repo"
  repoUrl: z.string().url(),
  description: z.string().optional(),
});

/**
 * @desc Returns all Projects that belong to the signed-in DEVELOPER.
 *       Returns an empty array when no projects have been registered yet —
 *       the frontend will show the "connect a repo" empty state.
 *
 * @returns 200 { projects: Project[] }
 */
export async function GET() {
  const session = await getServerSession(authOptions);

  if (!session?.user?.id) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }

  const projects = await prisma.project.findMany({
    where: getProjectAccessFilter(session.user),
    orderBy: { name: 'asc' },
    select: { id: true, name: true, githubFullName: true, repoUrl: true, description: true, settings: true },
  });

  // Mask sensitive keys in settings
  const sanitizedProjects = projects.map(p => {
    const hasConfig = p.settings && typeof p.settings === 'object' && Object.values(p.settings).some(v => typeof v === 'string' && v.trim().length > 0 && v !== '********');
    return {
      ...p,
      hasConfig: !!hasConfig,
      settings: p.settings ? {
        ...(p.settings as Record<string, unknown>),
        figmaApiKey: (p.settings as any).figmaApiKey ? '********' : undefined,
        chromaticApiKey: (p.settings as any).chromaticApiKey ? '********' : undefined,
      } : null
    };
  });

  return NextResponse.json({ projects: sanitizedProjects });
}

// Never `settings`: it holds integration keys.
const PROJECT_FIELDS = { id: true, name: true, githubFullName: true, repoUrl: true, description: true } as const;

/**
 * @desc Registers (imports) a GitHub repository as a Project for the signed-in user.
 *       Connecting never transfers ownership, so orphaned projects (no owner) are
 *       never claimed. A repository nobody registered is created for the caller;
 *       the owner's second "Connect" updates its metadata; a user who can already
 *       see the project (access grant, ADMIN, superuser) gets it back unchanged;
 *       anyone else is refused.
 *
 * @param req Body: { name, githubFullName, repoUrl, description? }
 * @returns 201 { project } when created, 200 { project } when it already exists
 *          for the caller, 409 when another user's project has this repository
 *          or this name.
 */
export async function POST(req: Request) {
  const session = await getServerSession(authOptions);

  if (!session?.user?.id) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }

  const body: unknown = await req.json();
  const parsed = RegisterProjectSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      { message: 'Invalid request body', errors: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const { name, githubFullName, repoUrl, description } = parsed.data;

  const findByRepo = () =>
    prisma.project.findUnique({ where: { githubFullName }, select: { id: true, ownerId: true } });

  let existing = await findByRepo();

  if (!existing) {
    try {
      const project = await prisma.project.create({
        data: { name, githubFullName, repoUrl, description, ownerId: session.user.id },
        select: PROJECT_FIELDS,
      });
      return NextResponse.json({ project }, { status: 201 });
    } catch (error) {
      if ((error as { code?: string }).code !== 'P2002') throw error;
      // A concurrent connect of this repository won the race (possibly the caller's own):
      // judge the project it created like any existing one. No row means the name clashed.
      existing = await findByRepo();
      if (!existing) return alreadyRegistered();
    }
  }

  if (existing.ownerId === session.user.id) {
    try {
      const project = await prisma.project.update({
        where: { id: existing.id },
        data: { name, repoUrl, description },
        select: PROJECT_FIELDS,
      });
      return NextResponse.json({ project }, { status: 200 });
    } catch (error) {
      // The new name belongs to another project.
      if ((error as { code?: string }).code !== 'P2002') throw error;
      return alreadyRegistered();
    }
  }

  const shared = await prisma.project.findFirst({
    where: { id: existing.id, ...getProjectAccessFilter(session.user) },
    select: PROJECT_FIELDS,
  });
  if (shared) {
    return NextResponse.json({ project: shared }, { status: 200 });
  }

  return alreadyRegistered();
}

function alreadyRegistered() {
  return NextResponse.json(
    {
      message:
        'Another project already uses this repository or this name. If it is the repository, ask the project owner to share it with you; if it is the name, choose another.',
    },
    { status: 409 },
  );
}
