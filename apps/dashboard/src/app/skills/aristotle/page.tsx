import AristotleClient from '@/components/aristotle/AristotleClient';
import { authOptions } from '@/lib/auth';
import type { Metadata } from 'next';
import { getServerSession } from 'next-auth';
import { redirect } from 'next/navigation';

export const metadata: Metadata = {
  title: 'Aristotle - Interlink',
  description: 'Think a problem through with questions before code.',
};

/**
 * Signed-in users only. src/proxy.ts already redirects anonymous visitors;
 * this check keeps the page closed if the matcher there is ever changed.
 */
export default async function AristotlePage() {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    redirect('/signin');
  }

  return <AristotleClient />;
}
