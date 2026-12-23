import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { labEnabled } from '@/lab-flag';

export const dynamic = 'force-dynamic';

/**
 * A second check behind the proxy, which is what guarantees the 404: a layout's
 * notFound() can come after streaming has started, and then the status is 200.
 */
export default function LabLayout({ children }: { children: ReactNode }) {
  if (!labEnabled()) notFound();
  return children;
}
