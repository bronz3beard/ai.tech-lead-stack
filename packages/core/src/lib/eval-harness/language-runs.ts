/**
 * Whether a run of all tests really takes the tests of one file: the tool must
 * look for them there, the project they are in must belong to the run, and no
 * setting may leave tests out. Read with text patterns, so a doubt is a no.
 * Pure.
 */
import path from 'node:path';

import type { PlainRun } from './language-checks';
import { lex } from './lex';

interface Text {
  file: string;
  text: string;
}
/** What the settings of a language say. Files by their name alone. */
interface Rule {
  /** A folder with one is a project of its own. */
  project?: RegExp;
  /** It names the projects a run from its folder takes too. */
  lists?: RegExp;
  /** Settings that can leave tests out of a plain run, and how they say so. */
  settings?: RegExp;
  omits?: RegExp;
  /** Whether a file leaves tests out of any run, wherever it is. */
  omitsAnywhere?: (text: Text) => boolean;
}
const JVM_OMITS =
  /skipTests|skipITs|maven\.test\.|testFailureIgnore|<skip>\s{0,99}(?!false|\s)|<(?:excludes?|includes?|groups|excludedGroups)>|(?:exclude|include)(?:Tags|Categories|TestsMatching)|ignoreFailures|onlyIf|enabled[ \t]{0,9}=[ \t]{0,9}false|(?:exclude|include)[ \t]{0,9}\(?[ \t]{0,9}["']|Test[ \t]{0,9}\/[ \t]{0,9}testOptions/;
const RULES: Readonly<Record<string, Rule>> = {
  go: { project: /^go\.mod$/ },
  rust: {
    project: /^Cargo\.toml$/,
    lists: /^Cargo\.toml$/,
    settings: /^Cargo\.toml$/,
    omits: /^[ \t]*(?:test|harness|autotests)[ \t]*=[ \t]*false|^\[\[test\]\]/m,
    omitsAnywhere: ({ file, text }) =>
      file.endsWith('nextest.toml') && /^[ \t]*default-filter/m.test(text),
  },
  jvm: {
    project: /^(?:pom\.xml|build\.gradle(?:\.kts)?|build\.sbt)$/,
    lists: /^(?:pom\.xml|settings\.gradle(?:\.kts)?)$/,
    settings: /^(?:pom\.xml|build\.gradle(?:\.kts)?|build\.sbt)$/,
    omits: JVM_OMITS,
    // The parent of a module, and what build scripts share.
    omitsAnywhere: ({ file, text }) =>
      (/(?:^|\/)(?:buildSrc|build-logic|\.mvn)\//.test(file) ||
        /(?:^|\/)(?!build\.|settings\.)[^/]+\.gradle(?:\.kts)?$/.test(file) ||
        (file.endsWith('pom.xml') && text.includes('<packaging>pom<'))) &&
      JVM_OMITS.test(plainText({ file, text })),
  },
  dotnet: {
    project: /\.(?:cs|fs|vb)proj$/,
    lists: /\.slnx?$/,
    settings: /\.(?:cs|fs|vb)proj$|^Directory\.Build\.(?:props|targets)$/,
    omits:
      /<IsTestProject>[ \t]{0,9}false|<Compile[ \t]{1,9}Remove|RunSettingsFilePath|VSTestTestCaseFilter/i,
  },
  ruby: {
    settings: /^\.rspec(?:-local)?$/,
    omits:
      /(?:^|\s)-(?:-tag|-pattern|-exclude-pattern|-example|-dry-run|[tPe])\b/,
    // Any helper may hold a filter.
    omitsAnywhere: ({ file, text }) =>
      /(?:^|\/)(?:spec|test)\/.*\.rb$/.test(file) &&
      (/filter_run_excluding|(?:ex|in)clusion_filter|\.(?:exclude_)?pattern[ \t]{0,9}=(?!=)/.test(
        text
      ) ||
        // With the setting it is a filter for the tests that ask for it.
        (/filter_run(?:_including)?[ \t(]/.test(text) &&
          !/run_all_when_everything_filtered[ \t]*=[ \t]*true/.test(text))),
  },
  php: {
    settings: /^phpunit\.xml(?:\.dist)?$/,
    omits: /defaultTestSuite|<groups>/,
  },
  swift: {},
  dart: {
    settings: /^dart_test\.yaml$/,
    omits:
      /^[ \t]*(?:paths|filename|(?:exclude_|include_)?(?:tags|names)|skip)[ \t]*:|^[ \t]*test_on[ \t]*:(?![ \t]*["']?vm\b)/m,
  },
  elixir: {
    settings: /^mix\.exs$|^test_helper\.exs$/,
    // `test: [...]` gives the command another meaning, unless it is in there.
    omits:
      /\bexclude:|\bapps:|\btest_(?:paths|pattern)\b|\btest:\s{0,9}\[(?![^\]]{0,500}"test")/,
    // Mix takes the settings of ExUnit from here too.
    omitsAnywhere: ({ file, text }) =>
      /(?:^|\/)config\/\w+\.exs$/.test(file) &&
      /:ex_unit\b[\s\S]{0,500}?\bexclude\b/.test(text),
  },
};
/** Files without a language of their own that the rules read. */
export const isProjectFile = (file: string) => {
  const name = path.posix.basename(file);
  return (
    name === 'pubspec.yaml' ||
    name === 'composer.json' ||
    Object.values(RULES).some((r) =>
      [r.project, r.lists, r.settings].some((p) => p?.test(name))
    ) ||
    /\.gradle$|(?:^|\/)\.mvn\/\w+\.config$|(?:^|\/)nextest\.toml$/.test(file)
  );
};

/** What stands between the first `<name` and its end; '' without one. */
function inside(text: string, name: string) {
  const start = text.indexOf(`<${name}`);
  const end = text.indexOf(`</${name}>`, start);
  return start < 0 || end < 0 ? '' : text.slice(start, end);
}
/** The text without what stands between `open` and `close`, if it may go. */
const without = ({
  text,
  open,
  close,
  mayGo = () => true,
}: {
  text: string;
  open: string;
  close: string;
  mayGo?: (part: string) => boolean;
}) =>
  text
    .split(open)
    .map((part, i) => {
      const end = part.indexOf(close);
      const inner = end < 0 ? part : part.slice(0, end);
      if (i === 0 || !mayGo(inner)) return part;
      return end < 0 ? '' : part.slice(end + close.length);
    })
    .join('');
/** A settings file without comments. Of the plugins in a pom only surefire
 * runs tests: `<excludes>` of another one, as for Lombok, leaves out none. */
function plainText({ file, text }: Text): string {
  if (/\.(?:gradle|kts|sbt)$/.test(file))
    return lex({ file, text }).uncommented;
  const plain = without({ text, open: '<!--', close: '-->' }).replace(
    /(?<!\S)(?:#|\/\/)[^\n]*/g,
    ''
  );
  return file.endsWith('pom.xml')
    ? without({
        text: plain,
        open: '<plugin>',
        close: '</plugin>',
        mayGo: (plugin) => !plugin.includes('surefire'),
      })
    : plain;
}

/** What the settings of a run name as its projects, and no other name in there:
 * a build has a name too, and packages, and folders that it only shows. */
function projectsIn({ name, text }: { name: string; text: string }): string[] {
  const all = (from: string, pattern: RegExp) =>
    [...from.matchAll(pattern)].map((m) => m[1]);
  const quoted = /["']([^"'\n]{1,500})["']/g;
  if (name === 'pom.xml')
    // Only some runs take the modules of a profile.
    return text.includes('<profiles>') ? [] : all(text, /<module>([^<]*)</g);
  if (name === 'Cargo.toml')
    return /^[ \t]*(?:exclude|default-members)\b/m.test(text)
      ? []
      : all(
          /^[ \t]*members[ \t]*=[ \t]*\[([^\]]*)/m.exec(text)?.[1] ?? '',
          quoted
        );
  if (name.startsWith('settings.'))
    // What stands in a block may hang on a condition, and a project may be told
    // to live in another folder.
    return text.includes('projectDir')
      ? []
      : all(
          text.replace(/\{[^{}]*\}/g, ''),
          /^[ \t]*include\b[ \t]{0,9}\(?\s{0,99}((?:["'][^"'\n]{1,500}["']\s{0,99},\s{0,99})*["'][^"'\n]{1,500}["'])/gm
        ).flatMap((list) => all(list, quoted));
  return all(
    text,
    /["']([^"'\n]{1,500})[\\/][^"'\\/\n]{1,500}\.\w{2}proj["']/g
  );
}
/** Whether the list of projects has the one in `dir`. */
const hasProject = (list: { name: string; text: string }, dir: string) =>
  projectsIn(list)
    .map((p) => path.posix.normalize(p.trim().replace(/[\\:]+/g, '/')))
    .map((p) => p.replace(/^\/|\/$/g, ''))
    .some((p) => p === dir || p === `${path.posix.dirname(dir)}/*`);
/** Whether a suite of `phpunit.xml` has the file. */
function inSuite(text: string, file: string) {
  const suites = inside(text, 'testsuites');
  return (
    !suites.includes('<exclude') &&
    [...suites.matchAll(/<directory>([^<]*)</g)]
      .map((m) => path.posix.normalize(`${m[1].trim()}/`))
      .some((dir) => dir === './' || file.startsWith(dir))
  );
}

/** The folders above a file, from its own to that of the repository. */
export function foldersAbove(file: string): string[] {
  const above = [path.posix.dirname(file)];
  while (above.at(-1) !== '.') above.push(path.posix.dirname(above.at(-1)!));
  return above;
}

/** For the settings of a repository: whether `run` surely takes the tests in
 * `file`. */
export function runsTest(texts: readonly Text[]) {
  const byDir = new Map<string, { name: string; text: string }[]>();
  for (const { file, text } of texts) {
    if (!isProjectFile(file) && path.posix.basename(file) !== 'Package.swift')
      continue;
    const dir = path.posix.dirname(file);
    const own = {
      name: path.posix.basename(file),
      text: plainText({ file, text }),
    };
    byDir.set(dir, [...(byDir.get(dir) ?? []), own]);
  }
  const omitting = new Set(
    Object.entries(RULES)
      .filter(([, rule]) => texts.some((t) => rule.omitsAnywhere?.(t)))
      .map(([language]) => language)
  );
  return ({
    run,
    file,
    language,
  }: {
    run: PlainRun;
    file: string;
    language: string;
  }): boolean => {
    /** `dotnet test a/Shop.sln` runs what that file names, and nothing else. */
    const target = / ([\w./\\-]+\.(?:slnx?|\w{2}proj))(?= |$)/
      .exec(run.command)?.[1]
      .replaceAll('\\', '/');
    const top = path.posix.join(run.dir, path.posix.dirname(target ?? '.'));
    const rule = RULES[language];
    const named = (dir: string, pattern?: RegExp) =>
      (byDir.get(dir) ?? []).filter((f) => pattern?.test(f.name));
    const isTarget = (f: { name: string }) =>
      !target || f.name === path.posix.basename(target);
    let rel = path.posix.relative(top, file);
    // At the top of an umbrella `mix test` runs the tests of its apps only.
    if (named(top, /^mix\.exs$/).some((f) => /\bapps_path:/.test(f.text))) {
      const app = /^apps\/[^/]+\//.exec(rel)?.[0] ?? '';
      const isApp = named(path.posix.join(top, app, '.'), /^mix\.exs$/).length;
      if (!app || !isApp) return false;
      rel = rel.slice(app.length);
    }
    if (!rule || rel.startsWith('../') || !run.takes.test(rel)) return false;
    const above = foldersAbove(file);
    const own = above.find((d) => named(d, rule.project).length > 0);
    /** A C# project takes nothing from the project file of a folder above. */
    const isOther = (d: string, name: string) =>
      language === 'dotnet' && d !== own && rule.project?.test(name);
    if (
      omitting.has(language) ||
      above.some((d) =>
        named(d, rule.settings).some(
          (f) => rule.omits?.test(f.text) && !isOther(d, f.name)
        )
      )
    )
      return false;
    if (language === 'php') {
      const folder = /(?:phpunit|pest|test) (?:\.\/)?(\w[\w/-]*)(?= |$)/
        .exec(run.command)?.[1]
        .replace(/\/$/, '');
      if (folder) return rel.startsWith(`${folder}/`);
      // Without its settings PHPUnit looks for no tests at all.
      const suites = named(top, rule.settings);
      return suites.length > 0 && suites.every((f) => inSuite(f.text, rel));
    }
    if (language === 'swift')
      return named(top, /^Package\.swift$/).every((f) =>
        f.text.includes(`"${rel.split('/')[1]}"`)
      );
    const inRun = above.slice(0, above.indexOf(top) + 1);
    const project = inRun.find((d) => named(d, rule.project).length > 0) ?? top;
    if (project === top)
      return !target || named(top, rule.project).some(isTarget);
    const lists = named(top, rule.lists).filter(isTarget);
    const isOnlyRoot =
      language === 'rust' &&
      !/ --(?:workspace|all)\b/.test(run.command) &&
      lists.some((f) => /^\[package\]/m.test(f.text));
    return (
      !isOnlyRoot &&
      lists.some((f) => hasProject(f, path.posix.relative(top, project)))
    );
  };
}
