/**
 * Stack discovery, shared by the toolbox: the languages of a repository, from
 * file extensions and manifest names only (no file is read). This table is the
 * one list of languages and manifests; eval-harness, reflexion-loop and the
 * `discover_stack` MCP tool all read it. `coverage` says how eval-harness
 * reads a language: `parsed` (syntax tree), `rules` (the SDK rules in
 * `ai-rules.ts`, then the signals) or `signals` (provider hosts and agent CLIs
 * only). Pure and deterministic.
 */
import path from 'node:path';

import { z } from 'zod';

import { repoPath } from '../findings/audit-finding-schema';

export const coverageSchema = z.enum(['parsed', 'rules', 'signals']);
export type Coverage = z.infer<typeof coverageSchema>;

/** The wording of each level, shared by the stack line and the report. */
export const COVERAGE_TEXT: Readonly<Record<Coverage, string>> = {
  parsed: 'parsed',
  rules: 'SDK rules',
  signals: 'provider hosts only',
};

export const stackLanguageSchema = z.strictObject({
  id: z.string().min(1),
  label: z.string().min(1),
  files: z.number().int().min(0),
  manifests: z.array(repoPath),
  coverage: coverageSchema,
});

export type StackLanguage = z.infer<typeof stackLanguageSchema>;

/** id | label | extensions | manifests (`*.x`: any name ending in `.x`) |
 * coverage. */
const TABLE = `
typescript-javascript|TypeScript/JavaScript|.ts .tsx .mts .cts .js .mjs .cjs|package.json tsconfig.json deno.json|parsed
python|Python|.py|pyproject.toml requirements.txt setup.py setup.cfg Pipfile|rules
go|Go|.go|go.mod|rules
rust|Rust|.rs|Cargo.toml|rules
jvm|JVM (Java, Kotlin, Scala)|.java .kt .kts .scala|pom.xml build.gradle build.gradle.kts|rules
dotnet|.NET (C#, F#)|.cs .fs|*.csproj *.fsproj *.sln|rules
ruby|Ruby|.rb|Gemfile|rules
php|PHP|.php|composer.json|rules
swift|Swift|.swift|Package.swift|signals
dart|Dart|.dart|pubspec.yaml|signals
elixir|Elixir|.ex .exs|mix.exs|signals`;

/** Code outside the table: counted together as `other`, read for signals. */
export const OTHER_EXTENSIONS: ReadonlySet<string> = new Set(
  [
    '.c .h .cc .cpp .cxx .hpp .m .mm .zig .groovy .vue .svelte',
    '.sh .bash .zsh .ps1 .pl .pm .r .jl .nim .lua .hs .ml .clj .erl',
  ]
    .join(' ')
    .split(' ')
);

export const LANGUAGES = TABLE.trim()
  .split('\n')
  .map((line) => {
    const [id, label, extensions, manifests, coverage] = line.split('|');
    return {
      id,
      label,
      extensions: extensions.split(' '),
      manifests: manifests.split(' '),
      coverage: coverageSchema.parse(coverage),
    };
  });

/** The extensions eval-harness parses for touchpoints. */
export const PARSED_EXTENSIONS: ReadonlySet<string> = new Set(
  LANGUAGES.filter((l) => l.coverage === 'parsed').flatMap((l) => l.extensions)
);

const byCodeUnit = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const isManifest = (pattern: string, name: string) =>
  pattern.startsWith('*') ? name.endsWith(pattern.slice(1)) : name === pattern;

/** The code outside the table as one entry that names its extensions. */
function otherCode(files: readonly string[]): StackLanguage {
  const found = files
    .map((f) => path.posix.extname(f).toLowerCase())
    .filter((e) => OTHER_EXTENSIONS.has(e));
  return {
    id: 'other',
    label: `Other code (${[...new Set(found)].sort(byCodeUnit).join(' ')})`,
    files: found.length,
    manifests: [],
    coverage: 'signals',
  };
}

/** Languages with files or manifests among `files` (repo-relative), most
 * files first, then by id. */
export function discoverStack(files: readonly string[]): StackLanguage[] {
  const found = LANGUAGES.map(({ id, label, coverage }) => ({
    id,
    label,
    files: 0,
    manifests: [] as string[],
    coverage,
  }));
  for (const file of [...files].sort(byCodeUnit)) {
    const name = path.posix.basename(file);
    LANGUAGES.forEach((l, i) => {
      if (l.extensions.includes(path.posix.extname(name))) found[i].files += 1;
      if (l.manifests.some((m) => isManifest(m, name)))
        found[i].manifests.push(file);
    });
  }
  return [...found, otherCode(files)]
    .filter((l) => l.files > 0 || l.manifests.length > 0)
    .sort((a, b) => b.files - a.files || byCodeUnit(a.id, b.id));
}

/** Up to three manifests, then how many more. */
export function manifestText(manifests: readonly string[]): string {
  if (!manifests.length) return 'no manifest';
  const more = manifests.length > 3 ? ` +${manifests.length - 3} more` : '';
  return `manifests: ${manifests.slice(0, 3).join(', ')}${more}`;
}

/** `Python 3 files (SDK rules), TypeScript/JavaScript 1 file (parsed)`. */
export function stackLine(stack: readonly StackLanguage[]): string {
  if (!stack.length) return 'no code files or manifests found';
  return stack
    .map(
      (l) =>
        `${l.label} ${l.files} file${l.files === 1 ? '' : 's'} (${COVERAGE_TEXT[l.coverage]})`
    )
    .join(', ');
}
