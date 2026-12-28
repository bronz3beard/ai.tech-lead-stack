/** AI packages a parsed file uses whose calls no rule reads. */
import type ts from 'typescript';

import { UNREAD_PACKAGES } from '../stack/ai-rules';
import { importsOf, requiresOf } from './ast';
import { packageNamed } from './package-scripts';

const isUnread = (name: string) =>
  UNREAD_PACKAGES.some((entry) =>
    entry.endsWith('/') ? name.startsWith(entry) : name === entry
  );

/** The packages of `UNREAD_PACKAGES` that a file imports, not only for types. */
export function unreadPackages(sf: ts.SourceFile): string[] {
  const names = importsOf(sf)
    .filter((ref) => !ref.typeOnly)
    .map((ref) => ref.specifier)
    .concat(requiresOf(sf))
    .map(packageNamed)
    .filter(isUnread);
  return [...new Set(names)].sort();
}
