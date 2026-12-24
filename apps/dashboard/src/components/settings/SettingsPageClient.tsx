'use client';

import type { ApiTokenListItem } from '@/app/settings/api-token-actions';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import Link from 'next/link';
import { useState } from 'react';
import ApiTokensPanel from './ApiTokensPanel';
import ProfileForm from './ProfileForm';
import ProjectSharingPanel, { UIProjectAccess } from './ProjectSharingPanel';
import SharedProjectsReadOnly from './SharedProjectsReadOnly';

interface SettingsPageClientProps {
  role: string;
  projects: Array<UIProjectAccess>;
  apiTokens: ApiTokenListItem[];
  labEnabled: boolean;
}

export default function SettingsPageClient({
  role,
  projects,
  apiTokens,
  labEnabled,
}: SettingsPageClientProps) {
  const [activeTab, setActiveTab] = useState('profile');

  return (
    <div className="space-y-6">
      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
        <TabsList className="grid w-full grid-cols-3 max-w-[420px]">
          <TabsTrigger value="profile">Profile</TabsTrigger>
          <TabsTrigger value="projects">Projects</TabsTrigger>
          <TabsTrigger value="agent-tokens">Agent Tokens</TabsTrigger>
        </TabsList>

        <TabsContent value="profile" className="mt-8">
          <ProfileForm />
        </TabsContent>

        <TabsContent value="projects" className="mt-10">
          {role === 'DEVELOPER' || role === 'ADMIN' ? (
            <ProjectSharingPanel initialProjects={projects} />
          ) : (
            <SharedProjectsReadOnly />
          )}
        </TabsContent>

        <TabsContent value="agent-tokens" className="mt-10">
          <ApiTokensPanel projects={projects} initialTokens={apiTokens} />
        </TabsContent>
      </Tabs>
      {labEnabled && (
        <p className="text-sm text-muted-foreground">
          API keys, models and integrations are in the{' '}
          <Link href="/lab/settings" className="text-blue-500 hover:underline">
            lab settings
          </Link>
          .
        </p>
      )}
    </div>
  );
}
