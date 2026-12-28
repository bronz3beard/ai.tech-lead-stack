/**
 * Whether git ignores a file. The scripts here start no program, so this reads
 * the ignore lists itself: the private list of the clone and every
 * `.gitignore` from the top of the repository down to the file. In doubt the
 * file counts as ignored. A list named in the user's own git settings is not
 * read. Async reads only.
 */
import { lstat, readFile } from 'node:fs/promises';
import path from 'node:path';

interface Rule {
  parts: string[];
  /** `!`: takes a file back. */
  back: boolean;
  folderOnly: boolean;
}

const NOT_A_LIST = ['ENOENT', 'ENOTDIR', 'EISDIR'];
/** The text of a file, or none when there is no such file. */
const textOf = (file: string) =>
  readFile(file, 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (NOT_A_LIST.includes(error.code ?? '')) return '';
    throw error;
  });

function ruleOf(raw: string): Rule[] {
  let line = raw.trimEnd();
  if (line === '' || line.startsWith('#')) return [];
  const back = line.startsWith('!');
  if (back) line = line.slice(1);
  // Node reads these signs in other ways than git: such a rule ignores as
  // written, but it never takes a file back.
  if (back && /[\\{}()]/.test(line)) return [];
  line = line.replaceAll('\\', '');
  const folderOnly = line.endsWith('/');
  if (folderOnly) line = line.slice(0, -1);
  const parts = line.split('/');
  if (parts.length === 1) parts.unshift('**');
  else if (parts[0] === '') parts.shift();
  return [{ parts, back, folderOnly }];
}

/** One folder or file name against one part of a rule. The `x` lets a star
 * match a first dot, as it does in git. */
const nameFits = (name: string, part: string) =>
  name === part || path.matchesGlob(`x${name}`, `x${part}`);

function fits(names: readonly string[], parts: readonly string[]): boolean {
  if (parts.length === 0) return names.length === 0;
  const [part, ...rest] = parts;
  if (part === '**')
    return rest.length === 0
      ? names.length > 0
      : names.some((_, i) => fits(names.slice(i), rest));
  return (
    names.length > 0 && nameFits(names[0], part) && fits(names.slice(1), rest)
  );
}

/** The folder with `.git`, from `dir` upwards; `dir` itself without one. */
async function topOf(dir: string): Promise<string> {
  for (let at = dir; ; at = path.dirname(at)) {
    const found = await lstat(path.join(at, '.git')).catch(() => null);
    if (found) return at;
    if (at === path.dirname(at)) return dir;
  }
}

/** The private ignore list. In a worktree `.git` is a file that names a folder,
 * and that folder names the one all worktrees share. */
async function privateList(top: string): Promise<string> {
  const link = await textOf(path.join(top, '.git'));
  const own = link.startsWith('gitdir:')
    ? path.resolve(top, link.slice('gitdir:'.length).trim())
    : path.join(top, '.git');
  const shared = await textOf(path.join(own, 'commondir'));
  return textOf(path.join(path.resolve(own, shared.trim()), 'info/exclude'));
}

export async function gitIgnores({
  root,
  file,
}: {
  root: string;
  /** Repo-relative. */
  file: string;
}): Promise<boolean> {
  const top = await topOf(path.resolve(root));
  const names = path.relative(top, path.resolve(root, file)).split(path.sep);
  const rulesOf = (text: string) => text.split('\n').flatMap(ruleOf);
  const lists = [{ depth: 0, rules: rulesOf(await privateList(top)) }];
  for (let depth = 0; depth < names.length; depth++) {
    const list = path.join(top, ...names.slice(0, depth), '.gitignore');
    lists.push({ depth, rules: rulesOf(await textOf(list)) });
    const isFolder = depth < names.length - 1;
    // The last rule that fits decides.
    const last = lists
      .flatMap(({ depth: from, rules }) =>
        rules.filter(
          (r) =>
            (isFolder || !r.folderOnly) &&
            fits(names.slice(from, depth + 1), r.parts)
        )
      )
      .at(-1);
    // Nothing in an ignored folder can be taken back.
    if (last && !last.back) return true;
  }
  return false;
}
