/**
 * Stack discovery, shared by the toolbox: the languages of a repository, from
 * file extensions and manifest names only (no file is read). This table is the
 * one list of languages and manifests; eval-harness, reflexion-loop and the
 * `discover_stack` MCP tool all read it. `scanned` marks the languages
 * eval-harness parses for touchpoints; it names every other one as not
 * scanned, never skipped silently. Pure and deterministic.
 */
import path from 'node:path';

import { z } from 'zod';

import { repoPath } from '../findings/audit-finding-schema';

export const stackLanguageSchema = z.strictObject({
  id: z.string().min(1),
  label: z.string().min(1),
  files: z.number().int().min(0),
  manifests: z.array(repoPath),
  scanned: z.boolean(),
});

export type StackLanguage = z.infer<typeof stackLanguageSchema>;

/** id | label | extensions | manifests (`*.x`: any name ending in `.x`) |
 * `scanned` when parsed for touchpoints. */
const TABLE = `
typescript-javascript|TypeScript/JavaScript|.ts .tsx .mts .cts .js .mjs .cjs|package.json tsconfig.json deno.json|scanned
python|Python|.py|pyproject.toml requirements.txt setup.py setup.cfg Pipfile|
go|Go|.go|go.mod|
rust|Rust|.rs|Cargo.toml|
jvm|JVM (Java, Kotlin, Scala)|.java .kt .kts .scala|pom.xml build.gradle build.gradle.kts|
dotnet|.NET (C#, F#)|.cs .fs|*.csproj *.fsproj *.sln|
ruby|Ruby|.rb|Gemfile|
php|PHP|.php|composer.json|
swift|Swift|.swift|Package.swift|
dart|Dart|.dart|pubspec.yaml|
elixir|Elixir|.ex .exs|mix.exs|`;

export const LANGUAGES = TABLE.trim()
  .split('\n')
  .map((line) => {
    const [id, label, extensions, manifests, scanned] = line.split('|');
    return {
      id,
      label,
      extensions: extensions.split(' '),
      manifests: manifests.split(' '),
      scanned: scanned === 'scanned',
    };
  });

/** The extensions eval-harness parses for touchpoints. */
export const SCANNED_EXTENSIONS: ReadonlySet<string> = new Set(
  LANGUAGES.filter((l) => l.scanned).flatMap((l) => l.extensions)
);

const byCodeUnit = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const isManifest = (pattern: string, name: string) =>
  pattern.startsWith('*') ? name.endsWith(pattern.slice(1)) : name === pattern;

/** Languages with files or manifests among `files` (repo-relative), most
 * files first, then by id. */
export function discoverStack(files: readonly string[]): StackLanguage[] {
  const found = LANGUAGES.map(({ id, label, scanned }) => ({
    id,
    label,
    files: 0,
    manifests: [] as string[],
    scanned,
  }));
  for (const file of [...files].sort(byCodeUnit)) {
    const name = path.posix.basename(file);
    LANGUAGES.forEach((l, i) => {
      if (l.extensions.includes(path.posix.extname(name))) found[i].files += 1;
      if (l.manifests.some((m) => isManifest(m, name)))
        found[i].manifests.push(file);
    });
  }
  return found
    .filter((l) => l.files > 0 || l.manifests.length > 0)
    .sort((a, b) => b.files - a.files || byCodeUnit(a.id, b.id));
}

/** Up to three manifests, then how many more. */
export function manifestText(manifests: readonly string[]): string {
  if (!manifests.length) return 'no manifest';
  const more = manifests.length > 3 ? ` +${manifests.length - 3} more` : '';
  return `manifests: ${manifests.slice(0, 3).join(', ')}${more}`;
}

/** `Python 3 files (not scanned), TypeScript/JavaScript 1 file (scanned)`. */
export function stackLine(stack: readonly StackLanguage[]): string {
  if (!stack.length) return 'no code files or manifests found';
  return stack
    .map(
      (l) =>
        `${l.label} ${l.files} file${l.files === 1 ? '' : 's'} (${l.scanned ? 'scanned' : 'not scanned'})`
    )
    .join(', ');
}
