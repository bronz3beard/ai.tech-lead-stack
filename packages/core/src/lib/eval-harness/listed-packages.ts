/**
 * The AI packages that a manifest lists (`requirements.txt`, `composer.json`),
 * and whether code is known to use them. A client that comes in without a type
 * leaves no import in its file, so without these a call on it would be lost
 * without a word. Pure.
 */
import path from 'node:path';

import { AI_RULES, type AiRule } from '../stack/ai-rules';
import { languageOf } from './language-links';
import { lex } from './lex';
import { installedPackages, type Manifest } from './package-scripts';
import { isAiPackage, isOfFamily } from './unread-packages';

interface Source {
  file: string;
  text: string;
}
/** An AI package that a manifest lists. */
export interface Listed {
  file: string;
  name: string;
  /** The rules that say what a use of it looks like; none for JavaScript. */
  rules: readonly AiRule[];
}

const NAME = /^\s*([A-Za-z0-9][\w.-]*)/;
const LISTS = /deps|depend|require/i;
/** A section (`[project]`), a key (`dependencies =`), a string, or a name on a
 * line of its own, as `setup.cfg` has it. */
const TOKEN =
  /^\[+(\w[^\]\n]*)\]|(?<![\w.-])([\w.-]+)[ \t]*=(?!=)|"([^"\n]*)"|'([^'\n]*)'|^[ \t]+([A-Za-z][\w.-]*)(?![\w.-]|[ \t]*=(?!=))/gm;

/** The names in the sections and under the keys that list dependencies. The
 * words for a search (`keywords`) and the extras of a package are none. */
function inSections(text: string): string[] {
  let isListing = false;
  let key = '';
  return [...text.matchAll(TOKEN)].flatMap((m) => {
    const [, section, set, double, single, bare] = m;
    if (section !== undefined) {
      isListing = LISTS.test(section) || /^(?:dev-)?packages$/.test(section);
      key = '';
      // `[dependencies.openai]` is the package itself.
      const [parent = '', name] = section.split('.').slice(-2);
      return name && LISTS.test(parent) ? [name.replace(/["']/g, '')] : [];
    }
    if (set !== undefined) {
      key = set;
      return isListing ? [set] : [];
    }
    const isListed =
      LISTS.test(key) || (isListing && !/^(?:extras|features)$/.test(key));
    return isListed ? (NAME.exec(double ?? single ?? bare)?.[1] ?? []) : [];
  });
}

/** Every first group of `pattern`; two groups are a group and a name. */
const each = (pattern: RegExp) => (text: string) =>
  [...text.matchAll(pattern)].map((m) => m.slice(1).join(':'));

/** The packages under `require` and `require-dev`. */
const inComposer = (text: string) =>
  each(/"require(?:-dev)?"\s*:\s*\{([^{}]*)\}/g)(text).flatMap(
    each(/"([^"\n]+)"\s*:/g)
  );

/** `github.com/acme/Chat`, and `Chat` as its module may be called. */
const inSwift = (text: string) => [
  ...each(/\burl:\s*"(?:https?:\/\/|git@)?([^"\n]+?)(?:\.git)?"/g)(
    text
  ).flatMap((url) => [url, path.posix.basename(url)]),
  ...each(/\.product\(\s*name:\s*"([^"\n]+)"/g)(text),
];

/** Manifests by name, a language whose comments look the same, and how their
 * dependencies are read. */
const READERS: readonly (readonly [
  RegExp,
  string,
  (text: string) => string[],
])[] = [
  [/^requirements\.txt$/, 'py', each(/^[ \t]*([\w.-]+)/gm)],
  [/^(?:pyproject\.toml|Cargo\.toml|Pipfile|setup\.\w+)$/, 'py', inSections],
  // A package that another one brings has the comment `// indirect`.
  [
    /^go\.mod$/,
    '',
    each(
      /^[ \t]*(?:require[ \t]+)?([\w.-]+\/\S+)[ \t]+v\S+[ \t]*(?:\/\/(?![ \t]*indirect).*)?$/gm
    ),
  ],
  [
    /^pom\.xml$/,
    'vue',
    each(/<groupId>\s*([\w.-]+)\s*<\/groupId>\s*<artifactId>\s*([\w.-]+)\s*</g),
  ],
  [/^build\.gradle/, 'kt', each(/["']([\w.-]+:[\w.-]+)[:"']/g)],
  [
    /\.(?:cs|fs)proj$/,
    'vue',
    each(/<PackageReference\b[^<>]*?\bInclude\s*=\s*"([^"\n]+)"/g),
  ],
  [/^Gemfile$/, 'rb', each(/^[ \t]*gem[ \t(]+["']([^"'\n]+)["']/gm)],
  [/^composer\.json$/, 'php', inComposer],
  [/^Package\.swift$/, 'swift', inSwift],
  [/^pubspec\.yaml$/, 'py', each(/^[ \t]+(\w+)[ \t]*:/gm)],
  [/^mix\.exs$/, 'exs', each(/\{\s*:(\w+)\s*,/g)],
  [/^deno\.json$/, 'js', each(/"(?:npm|jsr):\/?((?:@[^/"\n]+\/)?[^@/"\n]+)/g)],
];
const readerOf = (file: string) =>
  READERS.find(([name]) => name.test(path.posix.basename(file)));
/** `package.json` has its own reader, and a `.sln` lists no package. */
export const listsPackages = (file: string) => readerOf(file) !== undefined;

const plain = (name: string) => name.toLowerCase().replace(/[-_.]+/g, '-');
/** `langchain-openai` is of `langchain`. A package with call forms is meant
 * alone: `openai-whisper` is another one than `openai`. */
const isListedAs = (rule: AiRule, name: string) => {
  const own = plain(rule.listedAs ?? rule.package);
  const isFamily = rule.calls.length === 0 || rule.language === 'jvm';
  return (
    name === own ||
    (name.startsWith(own) &&
      (isFamily ? /[-/:]/ : /[/:]/).test(name[own.length]))
  );
};

function listedIn({ file, text }: Source, language: string): Listed[] {
  const [, syntax, read] = readerOf(file)!;
  const names = read(
    syntax ? lex({ file: `x.${syntax}`, text }).uncommented : text
  );
  if (language === 'typescript-javascript')
    return names
      .filter(isAiPackage)
      .map((name) => ({ file, name, rules: [] as const }));
  const listed = names.map(plain);
  const own = AI_RULES.filter((r) => r.language === language);
  const found = new Set(
    own
      .filter((rule) => listed.some((name) => isListedAs(rule, name)))
      .map((rule) => rule.package)
  );
  return (
    [...found]
      // `dev.langchain4j` beside `dev.langchain4j:langchain4j-ollama`.
      .filter((name) => ![...found].some((n) => n.startsWith(`${name}:`)))
      .map((name) => ({
        file,
        name,
        rules: own.filter(
          (r) => r.package === name || name.startsWith(`${r.package}:`)
        ),
      }))
  );
}

/** The AI packages that the manifests list, those of this repository aside. */
export function listedPackages({
  texts,
  languages,
  manifests,
}: {
  /** The manifests but `package.json`. */
  texts: readonly Source[];
  /** Of each of these files. */
  languages: ReadonlyMap<string, string>;
  /** Every `package.json`. */
  manifests: readonly Manifest[];
}): Listed[] {
  const installed = installedPackages(manifests);
  return [
    ...texts.flatMap((t) => listedIn(t, languages.get(t.file)!)),
    ...manifests.flatMap(({ dir, packages = [] }) =>
      [...new Set(packages)]
        .filter((name) => installed.has(name) && isAiPackage(name))
        .map((name) => ({
          file: path.posix.join(dir, 'package.json'),
          name,
          rules: [],
        }))
    ),
  ];
}

/** Whether a file in a language that is not parsed uses the package. `text` has
 * no comments. */
export function isUsedIn({ name, rules }: Listed, { file, text }: Source) {
  const language = languageOf(file);
  return rules.some(
    (rule) =>
      rule.language === language &&
      (rule.imports.test(text) ||
        // Its other uses are known too: `import instructor`.
        (language === 'python' &&
          new RegExp(
            `^[ \\t]*(?:from|import)[ \\t]+${name.replace(/\W/g, '_')}\\b`,
            'm'
          ).test(text)))
  );
}

/** Whether JavaScript code uses the package, by all that it loads. */
export const isLoaded = ({ name, rules }: Listed, loaded: Iterable<string>) =>
  rules.length === 0 && [...loaded].some((other) => isOfFamily(name, other));
