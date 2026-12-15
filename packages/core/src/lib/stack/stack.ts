/**
 * Stack discovery for eval-harness: the languages under `--root`, from file
 * extensions and manifest names only (no file is read). This table is the one
 * list of languages. Only `scanned` ones are parsed for touchpoints; every
 * other one is named in the output as not scanned, never skipped silently.
 * Pure and deterministic.
 */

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
