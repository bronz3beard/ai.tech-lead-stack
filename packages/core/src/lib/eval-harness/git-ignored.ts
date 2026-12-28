/**
 * Whether git ignores a file. The scripts here start no program, so this reads
 * the ignore lists itself: the user's list in the home folder, the private list
 * of the clone and every `.gitignore` from the top of the repository down to the
 * file. In doubt the file counts as ignored, for example when only the letter
 * case differs. Not read: a list that the user's git settings or
 * `XDG_CONFIG_HOME` put somewhere else. Async reads only.
 */
import { lstat, readFile, realpath } from 'node:fs/promises';
import os from 'node:os';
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
  if (back && /[\\{}()[]/.test(line)) return [];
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

const lower = (text: string) => text.toLowerCase();
/** Capitals as signs that have no letter case: Node's globs ignore it on macOS. */
const withCase = (text: string) =>
  text.replace(/[A-Z]/g, (c) => String.fromCharCode(0xe000 + c.charCodeAt(0)));

/** Whether a rule is about these names. Git may look at letter case or not, by
 * a setting that is not read, so only a rule that takes a file back does. */
const isAbout = ({ parts, back }: Rule, names: readonly string[]) =>
  fits(names.map(withCase), parts.map(withCase)) ||
  (!back && fits(names.map(lower), parts.map(lower)));

/** The folder with `.git`, from `dir` upwards. */
async function topOf(dir: string): Promise<string | null> {
  for (let at = dir; ; at = path.dirname(at)) {
    const found = await lstat(path.join(at, '.git')).catch(() => null);
    if (found) return at;
    if (at === path.dirname(at)) return null;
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

/** As git does, without a byte order mark: it would be part of the first rule. */
const rulesOf = (text: string) =>
  text
    .replace(/^\uFEFF/, '')
    .split('\n')
    .flatMap(ruleOf);

/** Answers for any number of files under `root`, and reads each list once. */
export async function ignoredBy(
  root: string
): Promise<(file: string) => Promise<boolean>> {
  // The lists above a linked folder are those above the folder it leads to.
  const from = await realpath(root);
  const top = (await topOf(from)) ?? from;
  const users = await textOf(path.join(os.homedir(), '.config/git/ignore'));
  const above = [users, await privateList(top)].map((text) => ({
    depth: 0,
    rules: rulesOf(text),
  }));
  const read = new Map<string, Promise<Rule[]>>();
  const rulesIn = (folder: string) => {
    const known = read.get(folder);
    if (known) return known;
    const rules = textOf(path.join(folder, '.gitignore')).then(rulesOf);
    read.set(folder, rules);
    return rules;
  };
  return async (file) => {
    const names = path.relative(top, path.join(from, file)).split(path.sep);
    const lists = [...above];
    for (let depth = 0; depth < names.length; depth++) {
      const folder = path.join(top, ...names.slice(0, depth));
      lists.push({ depth, rules: await rulesIn(folder) });
      const isFolder = depth < names.length - 1;
      // The last rule that fits decides.
      const last = lists
        .flatMap(({ depth: first, rules }) =>
          rules.filter(
            (r) =>
              (isFolder || !r.folderOnly) &&
              isAbout(r, names.slice(first, depth + 1))
          )
        )
        .at(-1);
      // Nothing in an ignored folder can be taken back.
      if (last && !last.back) return true;
    }
    return false;
  };
}

/** As `ignoredBy`, for one who only wants to be sure that a file is not
 * ignored: a list that cannot be read counts as one that names it. */
export async function mayBeIgnored(
  root: string
): Promise<(file: string) => Promise<boolean>> {
  const isIgnored = await ignoredBy(root).catch(() => async () => true);
  return (file) => isIgnored(file).catch(() => true);
}

export const isInGit = async (root: string): Promise<boolean> =>
  (await topOf(await realpath(root))) !== null;

export const gitIgnores = async ({
  root,
  file,
}: {
  root: string;
  /** Repo-relative. */
  file: string;
}): Promise<boolean> => (await ignoredBy(root))(file);
