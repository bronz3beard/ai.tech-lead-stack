'use client';

import { startRegistration } from '@simplewebauthn/browser';
import { useState, useTransition, type FormEvent } from 'react';
import {
  finishPasskeyRegistration,
  removePasskey,
  startPasskeyRegistration,
  type PasskeyListItem,
} from '@/app/settings/passkey-actions';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

// One format on the server and in the browser, so hydration never differs by locale.
const day = (date: Date | null) => (date ? new Date(date).toISOString().slice(0, 10) : 'never');

/** Add and remove the passkeys that confirm it is really you when you approve a review. */
export default function PasskeysPanel({ initialPasskeys }: { initialPasskeys: PasskeyListItem[] }) {
  const [passkeys, setPasskeys] = useState(initialPasskeys);
  const [error, setError] = useState('');
  const [pending, startTransition] = useTransition();

  const add = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const name = String(new FormData(form).get('name') ?? '');
    startTransition(async () => {
      try {
        const started = await startPasskeyRegistration();
        if ('error' in started) return setError(started.error);
        const response = await startRegistration({ optionsJSON: started.options });
        const finished = await finishPasskeyRegistration({ name, response });
        if ('error' in finished) return setError(finished.error);
        setError('');
        setPasskeys((current) => [finished.item, ...current]);
        form.reset();
      } catch {
        // The browser throws when the person cancels or the device refuses.
        setError('No passkey was added. Try again, or use another device.');
      }
    });
  };

  const remove = (passkey: PasskeyListItem) => {
    if (!window.confirm(`Remove the passkey "${passkey.name}"? You can no longer approve with it.`)) return;
    startTransition(async () => {
      const result = await removePasskey(passkey.id).catch(() => ({ error: 'failed' }));
      if ('error' in result) return setError(`"${passkey.name}" could not be removed. Reload the page and try again.`);
      setError('');
      setPasskeys((current) => current.filter((p) => p.id !== passkey.id));
    });
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Add a passkey</CardTitle>
          <CardDescription>
            A passkey (your fingerprint, face or device PIN) confirms it is really you when you approve a review on this
            site. Agents and agent tokens can never approve. For your safety you can add one only within 15 minutes of
            signing in. Lost a device? Sign in again, add a new passkey, then remove the lost one.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={add} className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="passkey-name">Name</Label>
              <Input id="passkey-name" name="name" required maxLength={60} placeholder="Work laptop" />
            </div>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <Button type="submit" disabled={pending}>{pending ? 'Waiting for your device…' : 'Add passkey'}</Button>
          </form>
        </CardContent>
      </Card>
      {passkeys.length === 0 ? (
        <p className="text-sm text-muted-foreground">You have no passkeys.</p>
      ) : (
        <Table>
          <TableCaption>Your passkeys. The private part never leaves your device.</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead scope="col">Name</TableHead>
              <TableHead scope="col">Added</TableHead>
              <TableHead scope="col">Last used</TableHead>
              <TableHead scope="col"><span className="sr-only">Actions</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {passkeys.map((passkey) => (
              <TableRow key={passkey.id}>
                <TableCell className="font-medium">{passkey.name}</TableCell>
                <TableCell>{day(passkey.createdAt)}</TableCell>
                <TableCell>{day(passkey.lastUsedAt)}</TableCell>
                <TableCell>
                  <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => remove(passkey)}>
                    Remove<span className="sr-only"> {passkey.name}</span>
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}
