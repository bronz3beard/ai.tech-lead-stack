'use client';

import type { ApiTokenScope } from '@prisma/client';
import { useState, useTransition, type FormEvent } from 'react';
import { createApiToken, type ApiTokenListItem } from '@/app/settings/api-token-actions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  ALL_PROJECTS_NOTE,
  ALL_PROJECT_SCOPES,
  API_TOKEN_EXPIRY_DAYS,
  API_TOKEN_SCOPE_LABELS,
  DEFAULT_API_TOKEN_EXPIRY_DAYS,
  PROJECT_HINT,
} from '@/lib/api-token-options';

const SELECT_CLASS =
  'flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm focus:outline-none focus:ring-1 focus:ring-ring';
const SCOPES = Object.keys(API_TOKEN_SCOPE_LABELS) as ApiTokenScope[];

interface ApiTokenCreateFormProps {
  projects: Array<{ id: string; name: string }>;
  onCreated: (token: string, item: ApiTokenListItem) => void;
}

/** Name, project, scopes and expiry for a new agent token. */
export default function ApiTokenCreateForm({ projects, onCreated }: ApiTokenCreateFormProps) {
  const [scopes, setScopes] = useState<ApiTokenScope[]>([]);
  const [error, setError] = useState('');
  const [pending, startTransition] = useTransition();

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    startTransition(async () => {
      try {
        const result = await createApiToken({
          name: form.get('name'),
          projectId: form.get('projectId'),
          expiresInDays: Number(form.get('expiresInDays')),
          scopes,
        });
        if ('error' in result) return setError(result.error);
        setError('');
        onCreated(result.token, result.item);
      } catch {
        setError('The token could not be created. Try again, or reload the page if you were signed out.');
      }
    });
  };

  const toggleScope = (scope: ApiTokenScope, on: boolean) =>
    setScopes((current) => (on ? [...current, scope] : current.filter((s) => s !== scope)));

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div className="space-y-1">
        <Label htmlFor="token-name">Name</Label>
        <Input id="token-name" name="name" required maxLength={80} placeholder="ui-spec agent on my laptop" />
      </div>
      <div className="space-y-1">
        <Label htmlFor="token-project">Project</Label>
        <select
          id="token-project"
          name="projectId"
          required
          className={SELECT_CLASS}
          defaultValue=""
          aria-describedby="token-project-hint"
        >
          <option value="" disabled>Choose a project</option>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <p id="token-project-hint" className="text-xs text-muted-foreground">{PROJECT_HINT}</p>
      </div>
      <fieldset className="space-y-1">
        <legend className="text-sm font-medium">Scopes</legend>
        {SCOPES.map((scope) => (
          <label key={scope} className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={scopes.includes(scope)} onChange={(e) => toggleScope(scope, e.target.checked)} />
            {API_TOKEN_SCOPE_LABELS[scope]}
          </label>
        ))}
        {scopes.some((scope) => ALL_PROJECT_SCOPES.includes(scope)) && (
          <p role="note" className="rounded-md border border-amber-500/50 p-2 text-sm">
            {ALL_PROJECTS_NOTE}
          </p>
        )}
      </fieldset>
      <div className="space-y-1">
        <Label htmlFor="token-expiry">Expires after</Label>
        <select id="token-expiry" name="expiresInDays" className={SELECT_CLASS} defaultValue={DEFAULT_API_TOKEN_EXPIRY_DAYS}>
          {API_TOKEN_EXPIRY_DAYS.map((days) => <option key={days} value={days}>{days} days</option>)}
        </select>
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button type="submit" disabled={pending || scopes.length === 0}>{pending ? 'Creating…' : 'Create token'}</Button>
    </form>
  );
}
