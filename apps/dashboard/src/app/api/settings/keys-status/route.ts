import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@zenithfoundry/tech-lead-stack/db';

export async function GET() {
  const session = await getServerSession(authOptions);

  if (!session?.user?.id) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: {
      claudeApiKey: true,
      geminiApiKey: true,
      openaiApiKey: true,
      julesApiKey: true,
    },
  });

  if (!user) {
    return NextResponse.json({ message: 'User not found' }, { status: 404 });
  }

  // Only the keys this user saved count: the web app never uses server keys.
  return NextResponse.json({
    anthropic: Boolean(user.claudeApiKey?.trim()),
    gemini: Boolean(user.geminiApiKey?.trim()),
    openai: Boolean(user.openaiApiKey?.trim()),
    jules: Boolean(user.julesApiKey?.trim()),
  });
}
