'use client';

import { startAuthentication } from '@simplewebauthn/browser';
import { useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { finishApproval, startApproval } from './actions';

/** Approves one commit after the person confirms with their passkey. */
export default function ApproveButton({ project, commit }: { project: string; commit: string }) {
  const [error, setError] = useState('');
  const [approved, setApproved] = useState<{ approvedBy: string; approvedAt: Date } | null>(null);
  const [pending, startTransition] = useTransition();

  const approve = () =>
    startTransition(async () => {
      try {
        const started = await startApproval({ project, commit });
        if ('error' in started) return setError(started.error);
        const response = await startAuthentication({ optionsJSON: started.options });
        const finished = await finishApproval({ project, commit, response });
        if ('error' in finished) return setError(finished.error);
        setError('');
        setApproved(finished);
      } catch {
        // The browser throws when the person cancels or the device refuses.
        setError('Nothing was approved: your passkey was not used. Try again.');
      }
    });

  if (approved) {
    return (
      <p role="status" className="text-sm">
        Approved by {approved.approvedBy} at {new Date(approved.approvedAt).toISOString()}. The agent can go ahead with
        this commit.
      </p>
    );
  }
  return (
    <div className="space-y-2">
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button type="button" onClick={approve} disabled={pending}>
        {pending ? 'Waiting for your passkey…' : 'Approve with passkey'}
      </Button>
    </div>
  );
}
