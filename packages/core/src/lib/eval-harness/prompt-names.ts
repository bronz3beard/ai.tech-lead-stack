/**
 * Which prompts a text or a program names. Prompts are not imported, so evals,
 * check scripts and tests are joined to them by the paths they name. Pure.
 */
import path from 'node:path';

import ts from 'typescript';

import { importsOf, oncePer, pathsIn } from './ast';
import { resolveImport } from './import-graph';

type Sources = ReadonlyMap<string, ts.SourceFile>;

/** The strings in the top-level `const`s that `sf` imports by name from
 * another scanned file, also inside a list or an object. */
function importedText(sf: ts.SourceFile, sources: Sources): string[] {
  return importsOf(sf).flatMap(({ specifier, named }) => {
    const from = sf.fileName;
    const file = resolveImport({ from, specifier, files: sources });
    const names = new Set(named.map((n) => n.imported));
    return [...(file ? sources.get(file)!.statements : [])]
      .filter(ts.isVariableStatement)
      .map((s) => s.declarationList)
      .filter((l) => (l.flags & ts.NodeFlags.Const) !== 0)
      .flatMap((l) => [...l.declarations])
      .filter((d) => ts.isIdentifier(d.name) && names.has(d.name.text))
      .flatMap((d) => (d.initializer ? pathsIn(d.initializer) : []));
  });
}

/** Every path a file names, itself or through a `const` it imports. */
export const namesIn = (sf: ts.SourceFile | undefined, sources: Sources) =>
  sf ? [...pathsIn(sf), ...importedText(sf, sources)] : [];

/** Where the prompts of a folder are, and what a path has after that folder
 * when it names this one: `.claude/skills/a/SKILL.md` is the skill `a`. */
export function placeOf(file: string): { dir: string; forms: string[] } {
  const own = path.posix.dirname(file);
  const name = path.posix.basename(file, '.md');
  if (name !== 'SKILL') return { dir: own, forms: [name, `${name}.md`] };
  const skill = path.posix.basename(own);
  const forms = ['', '/SKILL.md', '/*', '/*.md'].map((end) => skill + end);
  return { dir: path.posix.dirname(own), forms };
}

/** What the paths into one folder name. */
interface Named {
  /** The folder itself, or a pattern in it. */
  folder: boolean;
  /** A name without an ending in it: a file, or a part of one. */
  open: boolean;
  files: Set<string>;
  /** A file somewhere in a longer text. */
  mentioned: Set<string>;
}

/** The parts of a path from the root of the repository, as far as they show:
 * `../`, `$ROOT/` and `**` at the start may lead there. */
function partsOf(word: string): string[] {
  const parts = word.split(/[/\\]/).filter((p) => p !== '' && p !== '.');
  const start = parts.findIndex((p) => !/^(?:\.\.|~|\*\*|\$.*)$/.test(p));
  return start < 0 ? [] : parts.slice(start);
}

/** The paths that `texts` name, by their first two folders. Every prompt lies
 * in a folder of that depth. */
const namedPaths = oncePer((texts: readonly string[]) => {
  const out = new Map<string, Named>();
  for (const text of texts) {
    const words = text.split(/[\s"'`()=;|&<>,]+/).filter(Boolean);
    words.forEach((word, i) => {
      const [top, dir, ...rest] = partsOf(word);
      if (dir === undefined) return;
      const key = `${top}/${dir}`;
      const named = out.get(key) ?? {
        folder: false,
        open: false,
        files: new Set(),
        mentioned: new Set(),
      };
      out.set(key, named);
      const isLast = i === words.length - 1;
      if (rest.length === 0 || /[*?[{$%]/.test(rest[0])) named.folder = true;
      else (isLast ? named.files : named.mentioned).add(rest.join('/'));
      if (rest.length === 1 && !path.posix.extname(rest[0])) named.open = true;
    });
  }
  return { byFolder: out, texts: new Set(texts) };
});

/** What `texts` name: this prompt (its path, or its folder and apart from that
 * its name), only its folder, or neither. A path to one prompt says nothing
 * about the others in the folder. */
export function namedIn(
  texts: readonly string[],
  file: string
): 'prompt' | 'folder' | null {
  const { dir, forms } = placeOf(file);
  const all = namedPaths(texts);
  const named = all.byFolder.get(dir);
  if (!named) return null;
  if (forms.some((f) => named.files.has(f))) return 'prompt';
  if (named.folder && forms.some((f) => all.texts.has(f))) return 'prompt';
  const isNear = named.folder || named.open;
  return isNear || forms.some((f) => named.mentioned.has(f)) ? 'folder' : null;
}
