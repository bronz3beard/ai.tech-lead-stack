'use client';

import { useState, useTransition } from 'react';
import { revokeApiToken, type ApiTokenListItem } from '@/app/settings/api-token-actions';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ALL_PROJECT_SCOPES, API_TOKEN_SCOPE_LABELS } from '@/lib/api-token-options';

// One format on the server and in the browser, so hydration never differs by locale.
const day = (date: Date | null) => (date ? new Date(date).toISOString().slice(0, 10) : 'never');

interface ApiTokensListProps {
  tokens: ApiTokenListItem[];
  onRevoked: (id: string) => void;
}

/** The caller's active agent tokens. Revoking one takes effect on its next request. */
export default function ApiTokensList({ tokens, onRevoked }: ApiTokensListProps) {
  const [error, setError] = useState('');
  const [pending, startTransition] = useTransition();

  const revoke = (token: ApiTokenListItem) => {
    if (!window.confirm(`Revoke "${token.name}"? Agents using it will be refused from their next request.`)) return;
    const failed = `"${token.name}" could not be revoked. Reload the page and try again.`;
    startTransition(async () => {
      try {
        if (!(await revokeApiToken(token.id))) return setError(failed);
        setError('');
        onRevoked(token.id);
      } catch {
        setError(failed);
      }
    });
  };

  if (tokens.length === 0) {
    return <p className="text-sm text-muted-foreground">You have no agent tokens.</p>;
  }

  return (
    <div className="space-y-2">
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Table>
        <TableCaption>Your agent tokens. Only the first characters of each are kept.</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead scope="col">Name</TableHead>
            <TableHead scope="col">Project</TableHead>
            <TableHead scope="col">Scopes</TableHead>
            <TableHead scope="col">Token</TableHead>
            <TableHead scope="col">Created</TableHead>
            <TableHead scope="col">Last used</TableHead>
            <TableHead scope="col">Expires</TableHead>
            <TableHead scope="col"><span className="sr-only">Actions</span></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {tokens.map((token) => {
            const expired = new Date(token.expiresAt) <= new Date();
            return (
              <TableRow key={token.id}>
                <TableCell className="font-medium">{token.name}</TableCell>
                <TableCell>
                  {token.project.name}
                  {token.scopes.some((scope) => ALL_PROJECT_SCOPES.includes(scope)) && (
                    <span className="block text-xs text-muted-foreground">Usage events and approvals: every project you can access</span>
                  )}
                </TableCell>
                <TableCell>
                  <ul className="flex flex-wrap gap-1">
                    {token.scopes.map((scope) => (
                      <li key={scope}><Badge variant="secondary" title={API_TOKEN_SCOPE_LABELS[scope]}>{scope}</Badge></li>
                    ))}
                  </ul>
                </TableCell>
                <TableCell><code>{token.prefix}…</code></TableCell>
                <TableCell>{day(token.createdAt)}</TableCell>
                <TableCell>{day(token.lastUsedAt)}</TableCell>
                <TableCell>{expired ? <Badge variant="destructive">expired</Badge> : day(token.expiresAt)}</TableCell>
                <TableCell>
                  <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => revoke(token)}>
                    Revoke<span className="sr-only"> {token.name}</span>
                  </Button>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
