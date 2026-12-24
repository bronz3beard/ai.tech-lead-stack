'use client';

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import ApiKeyCard from './ApiKeyCard';
import ConfigGuide from './ConfigGuide';
import OrchestratorDefaultsForm from './OrchestratorDefaultsForm';
import ProjectIntegrationsPanel from './ProjectIntegrationsPanel';
import ProjectModelRouting from './ProjectModelRouting';

export default function LabSettingsClient({ role }: { role: string }) {
  const managesProjects = role === 'DEVELOPER' || role === 'ADMIN';

  return (
    <Tabs defaultValue="api-keys" className="w-full">
      <TabsList className="flex-wrap justify-start group-data-horizontal/tabs:h-auto">
        <TabsTrigger value="api-keys">API Keys</TabsTrigger>
        <TabsTrigger value="defaults">Orchestrator Defaults</TabsTrigger>
        {managesProjects && (
          <>
            <TabsTrigger value="model-routing">Project Models</TabsTrigger>
            <TabsTrigger value="integrations">Integrations</TabsTrigger>
          </>
        )}
        <TabsTrigger value="setup">Setup Guide</TabsTrigger>
      </TabsList>

      <TabsContent value="api-keys" className="mt-10 space-y-6">
        <p className="text-sm text-muted-foreground mb-4">
          Manage your API keys for different AI models. The web app uses only
          the keys you save here: the default one for chat, and the ones for the
          models you pick under Orchestrator Defaults. It never falls back to a
          key on the server. Google&apos;s &quot;free_tier_requests&quot; quota
          errors mean your Gemini key is on the free tier; enable billing on
          that Google AI project for higher limits.
        </p>
        <ApiKeyCard provider="gemini" label="Gemini (Google)" isSystemDefault />
        <ApiKeyCard provider="jules" label="Google Jules (Agentic)" />
        <ApiKeyCard provider="claude" label="Claude (Anthropic)" />
        <ApiKeyCard provider="openai" label="ChatGPT (OpenAI)" />

        <hr className="border-zinc-800 my-8" />

        <div className="space-y-4 pt-2">
          <div>
            <h3 className="text-lg font-medium text-zinc-100">
              Infrastructure Keys
            </h3>
            <p className="text-sm text-muted-foreground mt-1">
              Manage API keys for execution environments and sandboxes. These
              are strictly used for infrastructure and do not have a default
              model functionality.
            </p>
          </div>

          <ApiKeyCard
            provider="e2b"
            label="Sandbox Environment API key"
            canBeDefault={false}
          />
          <p className="text-xs text-muted-foreground pl-1 mt-2">
            Provides a secure cloud sandbox for the AI agents to execute code
            and terminal commands. Learn more at{' '}
            <a
              href="https://e2b.dev"
              target="_blank"
              rel="noopener noreferrer"
              className="text-blue-400 hover:underline"
            >
              e2b.dev
            </a>
            .
          </p>
        </div>
      </TabsContent>

      <TabsContent value="defaults" className="mt-8">
        <OrchestratorDefaultsForm />
      </TabsContent>

      {managesProjects && (
        <>
          <TabsContent value="model-routing" className="mt-10">
            <ProjectModelRouting />
          </TabsContent>
          <TabsContent value="integrations" className="mt-10">
            <ProjectIntegrationsPanel />
          </TabsContent>
        </>
      )}
      <TabsContent value="setup" className="mt-8">
        <ConfigGuide />
      </TabsContent>
    </Tabs>
  );
}
