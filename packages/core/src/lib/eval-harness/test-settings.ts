/**
 * Which test files the settings of a runner take: `jest.config.js`, `jest` in a
 * `package.json`, `test` in a `vitest.config.ts`. A file is surely taken only
 * when every key that chooses files is plain text and fits it; settings of any
 * other form may leave it out. Pure.
 */
import path from 'node:path';

import ts from 'typescript';

import { importsOf, parseSource, unwrap } from './ast';
import { declaredAs } from './classify-provider';
import { resolveImport } from './import-graph';
import { type Manifest, under } from './package-scripts';

type Sources = ReadonlyMap<string, ts.SourceFile>;
type Objects = readonly ts.ObjectLiteralExpression[];

/** Whether a pattern of the settings fits a file; null when that is not known.
 * `root` is the folder that the settings start from. */
type Fits = (at: {
  pattern: string;
  file: string;
  root: string;
}) => boolean | null;

/** The place of the repository is not known, and an expression with many
 * repeats could take very long to try. */
const regex: Fits = ({ pattern, file, root }) => {
  const text = pattern.replace(/^<rootDir>\/?/, '');
  const isFromRoot = text !== pattern;
  const isLong = text.length > 200 || (text.match(/[*+{]/g) ?? []).length > 3;
  if (isLong || /<rootDir>|\)[*+{]/.test(text)) return null;
  if (text.startsWith('^') && !isFromRoot) return null;
  try {
    return isFromRoot
      ? new RegExp(`^(?:${text})`).test(path.posix.relative(root, file))
      : new RegExp(text).test(`/${file}`);
  } catch {
    return null;
  }
};
/** The same for a pattern with stars; `{1..9999999}` stands for that many. */
const glob = (pattern: string, file: string): boolean | null => {
  const isLong =
    pattern.length > 200 ||
    (pattern.match(/\*+/g) ?? []).length > 4 ||
    (pattern.match(/\{/g) ?? []).length > 3;
  if (isLong || /\*\(|\{[^}]*\.\./.test(pattern)) return null;
  // `+(a|b)` is meant once, and to try it more often takes very long.
  const isHit = path.posix.matchesGlob(file, pattern.replaceAll('+(', '@('));
  return isHit || (pattern.includes('+(') ? null : false);
};
const jestGlob: Fits = ({ pattern, file, root }) =>
  /^(?:<rootDir>|\*\*)\//.test(pattern)
    ? glob(
        pattern.replace(/^<rootDir>/, root || '.').replace(/^\.\//, ''),
        file
      )
    : null;
const vitestGlob: Fits = ({ pattern, file, root }) => {
  const at = path.posix.join(root, pattern);
  return file.startsWith(`${at}/`) || glob(at, file);
};
const playwrightGlob: Fits = ({ pattern, file, root }) =>
  /^\/.*\/\w*$/.test(pattern)
    ? regex({ pattern: pattern.replace(/^\/|\/\w*$/g, ''), file, root })
    : glob(pattern.replace(/^(?!\*\*\/)/, '**/'), file);

interface Kind {
  /** The names of its settings files; the first that is there counts. */
  files: readonly RegExp[];
  /** It also looks in the folders above. */
  isAbove?: boolean;
  /** Its settings are in this key. */
  section?: string;
  /** The keys with the folder that the others start from, and with those that
   * its tests are in. */
  root?: string;
  folders?: string;
  takes?: Readonly<Record<string, Fits>>;
  leaves?: Readonly<Record<string, Fits>>;
  /** What it takes without such a key. */
  usual?: readonly string[];
  /** Keys that choose tests in a way that is not read. */
  others: readonly string[];
}
/** Of those without `usual`, the settings are only searched for the keys. */
const KINDS: Readonly<Record<string, Kind>> = {
  jest: {
    files: [/^jest\.config\.\w+$/],
    isAbove: true,
    root: 'rootDir',
    folders: 'roots',
    takes: { testMatch: jestGlob, testRegex: regex },
    leaves: { testPathIgnorePatterns: regex, modulePathIgnorePatterns: regex },
    usual: ['**/__tests__/**/*.[jt]s?(x)', '**/?(*.)@(spec|test).[jt]s?(x)'],
    others: ['projects'],
  },
  vitest: {
    files: [/^vitest\.(?:config|workspace)\.\w+$/, /^vite\.config\.\w+$/],
    section: 'test',
    root: 'root',
    folders: 'dir',
    takes: { include: vitestGlob },
    leaves: { exclude: vitestGlob },
    usual: ['**/*.{test,spec}.?(c|m)[jt]s?(x)'],
    others: ['projects', 'workspace', 'testNamePattern'],
  },
  'playwright test': {
    files: [/^playwright\.config\.\w+$/],
    folders: 'testDir',
    takes: { testMatch: playwrightGlob },
    leaves: { testIgnore: playwrightGlob },
    usual: ['**/*.@(spec|test).?(c|m)[jt]s?(x)'],
    others: ['grep', 'grepInvert'],
  },
  mocha: {
    files: [/^\.mocharc(?:\.\w+)?$/],
    isAbove: true,
    others: 'spec ignore exclude file grep fgrep extension'.split(' '),
  },
  ava: { files: [/^ava\.config\.\w+$/], others: ['files', 'match'] },
  'bun test': { files: [/^bunfig\.toml$/], others: ['root'] },
  'deno test': { files: [/^deno\.jsonc?$/], others: ['include', 'exclude'] },
};
/** The keys of a `package.json` with the settings of a runner. */
export const SETTINGS_KEYS = ['jest', 'mocha', 'ava'];
/** Settings that are not parsed with the code. */
export const SETTINGS_FILE =
  /^(?:jest\.config\.json|\.mocharc(?:\.(?:jsonc?|ya?ml))?|vitest\.workspace\.json|bunfig\.toml|deno\.jsonc?)$/;

/** Functions from these give back the settings that they get, and their lists
 * (`configDefaults.exclude`) leave out no test of the repository. */
const PASSES_ON =
  /^(?:vite|vitest\/config|next\/jest(?:\.js)?|@playwright\/test|ts-jest|jest-config)$/;

const importOf = (x: ts.Identifier) =>
  importsOf(x.getSourceFile()).find((i) =>
    [i.defaultName, i.namespace, ...i.named.map((n) => n.local)].includes(
      x.text
    )
  );
const requiredIn = (call: ts.CallExpression) =>
  call.expression.getText() === 'require' &&
  call.arguments[0] &&
  ts.isStringLiteralLike(call.arguments[0])
    ? call.arguments[0].text
    : null;

/** Whether a name, or what is made with it, comes from such a module. */
function passesOn(e: ts.Expression): boolean {
  const x = unwrap(e);
  if (ts.isPropertyAccessExpression(x)) return passesOn(x.expression);
  if (ts.isCallExpression(x)) {
    const module = requiredIn(x);
    return module ? PASSES_ON.test(module) : passesOn(x.expression);
  }
  if (!ts.isIdentifier(x)) return false;
  const d = declaredAs(x);
  return d && ts.isVariableDeclaration(d) && d.initializer
    ? passesOn(d.initializer)
    : d === undefined && PASSES_ON.test(importOf(x)?.specifier ?? '');
}

/** What a file of settings gives. */
function exportOf(sf: ts.SourceFile | undefined): ts.Expression | undefined {
  for (const s of sf?.statements ?? []) {
    if (ts.isExportAssignment(s)) return s.expression;
    const e = ts.isExpressionStatement(s) ? s.expression : undefined;
    if (e && ts.isBinaryExpression(e) && e.left.getText() === 'module.exports')
      return e.right;
  }
  return undefined;
}

/** The objects that a value is made of; null when it may hold others. */
function objectsIn(
  value: ts.Expression | undefined,
  sources: Sources,
  depth = 0
): Objects | null {
  // No settings go through more files and functions than that.
  if (!value || depth > 20) return null;
  const x = unwrap(value);
  const all = (parts: readonly (ts.Expression | undefined)[]) => {
    const read = parts.map((p) => objectsIn(p, sources, depth + 1));
    return read.includes(null) ? null : read.flatMap((r) => r ?? []);
  };
  const ofFile = (specifier: string) => {
    const from = x.getSourceFile().fileName;
    const file = resolveImport({ from, specifier, files: sources });
    return all([exportOf(sources.get(file ?? ''))]);
  };
  if (ts.isObjectLiteralExpression(x)) {
    const spread = x.properties.filter(ts.isSpreadAssignment);
    const before = all(spread.map((p) => p.expression));
    return before && [...before, x];
  }
  if (ts.isIdentifier(x)) {
    const d = declaredAs(x);
    if (d && ts.isVariableDeclaration(d) && ts.isIdentifier(d.name))
      return all([d.initializer]);
    const from = d === undefined ? importOf(x) : undefined;
    return from?.defaultName === x.text ? ofFile(from.specifier) : null;
  }
  if (ts.isArrowFunction(x) || ts.isFunctionExpression(x)) {
    if (!ts.isBlock(x.body)) return all([x.body]);
    const [given, ...more] = x.body.statements.filter(ts.isReturnStatement);
    return given && more.length === 0 ? all([given.expression]) : null;
  }
  if (!ts.isCallExpression(x)) return null;
  const required = requiredIn(x);
  if (required) return ofFile(required);
  const made = unwrap(x.expression);
  const before = ts.isCallExpression(made) ? [made] : [];
  return passesOn(x) ? all([...before, ...x.arguments]) : null;
}

/** The values of a key; undefined for one that is not written there. */
const valuesOf = (objects: Objects, key: string | undefined) =>
  objects.flatMap((o) =>
    o.properties
      .filter((p) => key && p.name?.getText().replace(/['"]/g, '') === key)
      .map((p) => {
        if (ts.isShorthandPropertyAssignment(p)) return p.name;
        return ts.isPropertyAssignment(p) ? p.initializer : undefined;
      })
  );

/** The texts of a list or a single one, expressions with their slashes; null
 * for another form. */
function textsIn(value: ts.Expression | undefined): string[] | null {
  const x = value && unwrap(value);
  if (!x) return null;
  if (ts.isStringLiteralLike(x) || ts.isRegularExpressionLiteral(x))
    return [x.text];
  if (ts.isIdentifier(x)) {
    const d = declaredAs(x);
    return d && ts.isVariableDeclaration(d) ? textsIn(d.initializer) : null;
  }
  if (!ts.isArrayLiteralExpression(x)) return null;
  const all = x.elements.map((e) => {
    if (!ts.isSpreadElement(e)) return textsIn(e);
    return passesOn(e.expression) ? [] : null;
  });
  return all.includes(null) ? null : all.flatMap((a) => a ?? []);
}

/** Whether the settings of a runner surely take a test file. */
type Takes = (file: string) => boolean;
const NOT_SURE: Takes = () => false;

/** Reads the settings in one file, for a runner that starts from `dir`. */
function readSettings({
  kind,
  settings,
  dir,
  sources,
}: {
  kind: Kind;
  settings: ts.SourceFile;
  dir: string;
  sources: Sources;
}): Takes {
  const { root, folders, takes = {}, leaves = {}, usual = [], others } = kind;
  const chosenBy = [...Object.keys(takes), ...Object.keys(leaves), ...others];
  const keys = [...chosenBy, root ?? '', folders ?? ''];
  const isSetLater = (n: ts.Node): boolean =>
    (ts.isPropertyAccessExpression(n) &&
      keys.includes(n.name.text) &&
      !passesOn(n)) ||
    (ts.forEachChild(n, isSetLater) ?? false);
  const whole = objectsIn(exportOf(settings), sources);
  const parts = kind.section
    ? valuesOf(whole ?? [], kind.section).map((v) => objectsIn(v, sources))
    : [whole];
  if (!whole || parts.includes(null)) return NOT_SURE;
  const own = parts.flatMap((p) => p ?? []);
  const files = new Set([settings, ...whole.map((o) => o.getSourceFile())]);
  /** Those of playwright, when they choose no files. */
  const isPlainProject = (e: ts.Expression) => {
    const project = objectsIn(e, sources);
    return !!project && !keys.some((k) => valuesOf(project, k).length > 0);
  };
  const isOpen =
    [...files].some(isSetLater) ||
    others.some((k) => valuesOf(own, k).length > 0) ||
    // A preset of the repository may choose files too.
    valuesOf(own, 'preset').some(
      (v) => !/^['"][@\w]/.test(v?.getText() ?? '')
    ) ||
    valuesOf(own, 'projects').some(
      (v) =>
        !v ||
        !ts.isArrayLiteralExpression(v) ||
        !v.elements.every(isPlainProject)
    );
  const read = (names: readonly string[], from = own) =>
    names.flatMap((key) =>
      valuesOf(from, key).map((v) => ({ key, texts: textsIn(v) }))
    );
  const at = read([root ?? ''], [...new Set([...whole, ...own])]);
  const inFolders = read([folders ?? '']);
  const taken = read(Object.keys(takes));
  const left = read(Object.keys(leaves));
  const lists = [...at, ...inFolders, ...taken, ...left];
  if (isOpen || at.length > 1 || lists.some((l) => l.texts === null))
    return NOT_SURE;
  const below = (from: string, text: string) =>
    under(from, text.replace(/^<rootDir>\/?/, './')) ?? '..';
  const start = at[0] ? below(dir, at[0].texts![0] ?? '..') : dir;
  return (file) => {
    const isIn = (folder: string) =>
      /^\.?$/.test(folder) || file.startsWith(`${folder}/`);
    const fits = (by: Kind['takes'], key: string, pattern: string) =>
      by![key]({ pattern, file, root: start });
    return (
      isIn(start) &&
      inFolders.every((l) => l.texts!.some((t) => isIn(below(start, t)))) &&
      (taken.length > 0 ||
        usual.some((p) => path.posix.matchesGlob(file, p))) &&
      taken.every(({ key, texts }) => {
        const not = texts!.filter((t) => t.startsWith('!'));
        return (
          not.every((t) => fits(takes, key, t.slice(1)) === false) &&
          texts!.some((t) => fits(takes, key, t) === true)
        );
      }) &&
      left.every((l) => l.texts!.every((t) => fits(leaves, l.key, t) === false))
    );
  };
}

/** The settings of a runner that is started in the folder `at`, with those that
 * `--config` gives. */
export type SettingsOf = (runner: {
  name: string;
  at: string;
  given: readonly string[];
}) => Takes;

const plain = (dir: string) => (dir === '.' ? '' : dir);

/** Finds the settings of each runner. `texts` are those that are not parsed
 * with the code. */
export function settingsOf({
  sources,
  manifests,
  texts,
}: {
  sources: Sources;
  manifests: readonly Manifest[];
  texts: readonly { file: string; text: string }[];
}): SettingsOf {
  const all = new Map<string, ts.SourceFile | string>([
    ...sources,
    ...texts.map(({ file, text }) => [file, text] as const),
  ]);
  const kinds = Object.values(KINDS);
  const byFolder = new Map<string, string[]>();
  for (const file of all.keys()) {
    const { dir, base } = path.posix.parse(file);
    if (kinds.some((k) => k.files.some((f) => f.test(base))))
      byFolder.set(dir, [...(byFolder.get(dir) ?? []), file]);
  }
  const takesOf = ({
    kind,
    settings,
    dir,
  }: {
    kind: Kind;
    settings: ts.SourceFile | string;
    dir: string;
  }): Takes => {
    const text = typeof settings === 'string' ? settings : settings.text;
    if (!kind.usual) {
      const isOpen = kind.others.some((k) =>
        new RegExp(`\\b${k}\\b`).test(text)
      );
      return () => !isOpen;
    }
    const sf =
      typeof settings === 'string'
        ? parseSource({
            path: path.posix.join(dir, 'settings.js'),
            text: `module.exports = ${text}`,
          })
        : settings;
    return readSettings({ kind, settings: sf, dir, sources });
  };
  const find = ({ name, at, given }: Parameters<SettingsOf>[0]): Takes => {
    const kind = KINDS[name];
    const inFile = (file: string | null): Takes => {
      const settings = all.get(file ?? '');
      const dir = plain(path.posix.dirname(file ?? ''));
      return settings === undefined || !kind
        ? NOT_SURE
        : takesOf({ kind, settings, dir });
    };
    const every =
      (some: readonly Takes[]): Takes =>
      (file) =>
        some.every((takes) => takes(file));
    if (given.length > 0) return every(given.map((g) => inFile(under(at, g))));
    if (!kind) return () => true;
    for (let dir = plain(at); ; dir = plain(path.posix.dirname(dir))) {
      const here = byFolder.get(dir) ?? [];
      const files = kind.files
        .map((f) => here.filter((p) => f.test(path.posix.basename(p))))
        .find((some) => some.length > 0);
      const manifest = manifests.find((m) => m.dir === dir);
      const own = manifest?.settings?.[name];
      const found = [
        ...(files ?? []).map(inFile),
        ...(own === undefined
          ? []
          : [takesOf({ kind, settings: JSON.stringify(own), dir })]),
      ];
      if (found.length > 0) return every(found);
      const isLast =
        dir === '' || !kind.isAbove || (name === 'jest' && manifest);
      if (isLast) return takesOf({ kind, settings: '{}', dir: plain(at) });
    }
  };
  const known = new Map<string, Takes>();
  return (runner) => {
    const key = JSON.stringify([runner.name, runner.at, runner.given]);
    const takes = known.get(key) ?? find(runner);
    known.set(key, takes);
    return takes;
  };
}
