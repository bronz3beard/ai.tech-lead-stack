import { authOptions } from '@/lib/auth';
import { getServerSession } from 'next-auth';
import { redirect } from 'next/navigation';
import LabSettingsClient from './LabSettingsClient';

export default async function LabSettingsPage() {
  const session = await getServerSession(authOptions);
  if (!session) redirect('/signin');

  return (
    <div className="max-w-4xl mx-auto py-8 px-4 sm:px-6 lg:px-8">
      <h1 className="text-3xl font-bold text-foreground mb-8">Lab settings</h1>
      <LabSettingsClient role={session.user.role} />
    </div>
  );
}
