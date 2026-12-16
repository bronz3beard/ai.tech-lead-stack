'use client';

import { useState } from 'react';
import type { ApiTokenListItem } from '@/app/settings/api-token-actions';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import ApiTokenCreateForm from './ApiTokenCreateForm';
import ApiTokensList from './ApiTokensList';
import NewApiTokenNotice from './NewApiTokenNotice';

interface ApiTokensPanelProps {
  projects: Array<{ id: string; name: string }>;
  initialTokens: ApiTokenListItem[];
}

/** Create agent tokens for one project at a time; each new token is shown once. */
export default function ApiTokensPanel({ projects, initialTokens }: ApiTokensPanelProps) {
  const [tokens, setTokens] = useState(initialTokens);
  const [newToken, setNewToken] = useState('');

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Create an agent token</CardTitle>
          <CardDescription>
            An agent sends the token as <code>Authorization: Bearer &lt;token&gt;</code> to act as you, on one project, for the
            scopes you pick. It stops working when it expires, when you revoke it, or when you lose access to the project.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ApiTokenCreateForm
            projects={projects}
            onCreated={(token, item) => {
              setNewToken(token);
              setTokens((current) => [item, ...current]);
            }}
          />
          <NewApiTokenNotice token={newToken} />
        </CardContent>
      </Card>
      <ApiTokensList tokens={tokens} onRevoked={(id) => setTokens((current) => current.filter((t) => t.id !== id))} />
    </div>
  );
}
