'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

/** How long "Copied" stays before the button reads "Copy" again. */
export const COPY_FEEDBACK_MS = 2000;

type CopyState = 'idle' | 'copied' | 'failed';

/** The one moment a token is visible. The live region announces it to screen readers. */
export default function NewApiTokenNotice({ token }: { token: string }) {
  const [copy, setCopy] = useState<CopyState>('idle');
  const reset = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(reset.current), []);

  // A second click restarts the timer, so an earlier one never hides newer feedback.
  const copyToken = async () => {
    clearTimeout(reset.current);
    try {
      await navigator.clipboard.writeText(token);
      setCopy('copied');
    } catch {
      setCopy('failed');
    }
    reset.current = setTimeout(() => setCopy('idle'), COPY_FEEDBACK_MS);
  };

  return (
    <div aria-live="polite">
      {token && (
        <div className="mt-6 space-y-2 rounded-md border border-amber-500/50 p-4">
          <p className="text-sm font-medium">Copy this token now. It is not stored and will not be shown again.</p>
          <div className="flex gap-2">
            <Input readOnly value={token} aria-label="New agent token" onFocus={(e) => e.currentTarget.select()} />
            <Button type="button" variant="outline" onClick={copyToken}>
              {copy === 'copied' ? 'Copied ✓' : 'Copy'}
            </Button>
          </div>
          <p role="status" className="text-sm">
            {copy === 'copied' && 'Token copied to the clipboard.'}
            {copy === 'failed' && 'Could not copy. Select the token and press Ctrl+C (⌘C on a Mac).'}
          </p>
        </div>
      )}
    </div>
  );
}
