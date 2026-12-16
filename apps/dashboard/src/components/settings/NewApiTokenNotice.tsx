'use client';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

/** The one moment a token is visible. The live region announces it to screen readers. */
export default function NewApiTokenNotice({ token }: { token: string }) {
  return (
    <div aria-live="polite">
      {token && (
        <div className="mt-6 space-y-2 rounded-md border border-amber-500/50 p-4">
          <p className="text-sm font-medium">Copy this token now. It is not stored and will not be shown again.</p>
          <div className="flex gap-2">
            <Input readOnly value={token} aria-label="New agent token" onFocus={(e) => e.currentTarget.select()} />
            <Button type="button" variant="outline" onClick={() => navigator.clipboard.writeText(token)}>
              Copy
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
