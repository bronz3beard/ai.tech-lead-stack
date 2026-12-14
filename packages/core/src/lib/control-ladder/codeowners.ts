/**
 * The owners of one path in a CODEOWNERS file: the last line whose pattern is
 * exactly `/<path>` (GitHub lets the last matching line win). No glob matching,
 * so the answer never depends on a guess: no such line, a line without owners,
 * or an owner that is not a single user (a team or an email) throws.
 * Returns logins without the `@`.
 */
export function ownersOf({
  codeowners,
  path,
}: {
  codeowners: string;
  path: string;
}): string[] {
  const pattern = `/${path}`;
  const line = codeowners
    .split('\n')
    .map((text) =>
      text
        .replace(/(^|\s)#.*$/, '')
        .trim()
        .split(/\s+/)
    )
    .filter(([first]) => first === pattern)
    .at(-1);
  if (!line || line.length < 2) {
    throw new Error(`CODEOWNERS has no owners on a ${pattern} line`);
  }
  return line.slice(1).map((owner) => {
    if (!/^@[A-Za-z0-9-]+$/.test(owner)) {
      throw new Error(`CODEOWNERS owner ${owner} of ${pattern} is not a user`);
    }
    return owner.slice(1);
  });
}
