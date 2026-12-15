import {
  discoverStack,
  LANGUAGES,
  manifestText,
  SCANNED_EXTENSIONS,
  stackLanguageSchema,
  stackLine,
} from '../stack';

const rows = (files: string[]) =>
  discoverStack(files).map((l) => [l.label, l.files, l.manifests, l.scanned]);

describe('the language table', () => {
  it('scans TypeScript and JavaScript extensions only', () => {
    expect([...SCANNED_EXTENSIONS].sort()).toEqual(
      ['.cjs', '.cts', '.js', '.mjs', '.mts', '.ts', '.tsx'].sort()
    );
  });

  it('pins every language row and gives each extension one language', () => {
    expect(
      LANGUAGES.map((l) => [
        l.id,
        l.extensions.join(' '),
        l.manifests.join(' '),
        l.scanned,
      ])
    ).toEqual([
      [
        'typescript-javascript',
        '.ts .tsx .mts .cts .js .mjs .cjs',
        'package.json tsconfig.json deno.json',
        true,
      ],
      [
        'python',
        '.py',
        'pyproject.toml requirements.txt setup.py setup.cfg Pipfile',
        false,
      ],
      ['go', '.go', 'go.mod', false],
      ['rust', '.rs', 'Cargo.toml', false],
      [
        'jvm',
        '.java .kt .kts .scala',
        'pom.xml build.gradle build.gradle.kts',
        false,
      ],
      ['dotnet', '.cs .fs', '*.csproj *.fsproj *.sln', false],
      ['ruby', '.rb', 'Gemfile', false],
      ['php', '.php', 'composer.json', false],
      ['swift', '.swift', 'Package.swift', false],
      ['dart', '.dart', 'pubspec.yaml', false],
      ['elixir', '.ex .exs', 'mix.exs', false],
    ]);
    const extensions = LANGUAGES.flatMap((l) => l.extensions);
    expect(new Set(extensions).size).toBe(extensions.length);
    expect(LANGUAGES.every((l) => l.label)).toBe(true);
  });
});

describe('discoverStack', () => {
  it('counts files and lists manifests per language, most files first', () => {
    expect(
      rows([
        'svc/tests/test_app.py',
        'svc/app.py',
        'svc/pyproject.toml',
        'web/src/a.ts',
        'web/package.json',
        'api/Api.csproj',
        'api/build.gradle.kts',
        'README.md',
      ])
    ).toEqual([
      ['Python', 2, ['svc/pyproject.toml'], false],
      ['JVM (Java, Kotlin, Scala)', 1, ['api/build.gradle.kts'], false],
      ['TypeScript/JavaScript', 1, ['web/package.json'], true],
      ['.NET (C#, F#)', 0, ['api/Api.csproj'], false],
    ]);
  });

  it('is empty without code or manifests, and order-independent', () => {
    expect(discoverStack(['docs/x.md'])).toEqual([]);
    const files = ['b/go.mod', 'a/go.mod', 'b/main.go', 'a/x.rs'];
    expect(discoverStack(files)).toEqual(discoverStack([...files].reverse()));
  });

  it('names every language with its file count and scan status', () => {
    expect(stackLine(discoverStack(['a.ts', 'b.go', 'c.go']))).toBe(
      'Go 2 files (not scanned), TypeScript/JavaScript 1 file (scanned)'
    );
    expect(stackLine([])).toBe('no code files or manifests found');
  });

  it('lists up to three manifests, then how many more', () => {
    expect(manifestText([])).toBe('no manifest');
    expect(manifestText(['a', 'b', 'c', 'd', 'e'])).toBe(
      'manifests: a, b, c +2 more'
    );
  });
});

describe('stackLanguageSchema', () => {
  it('accepts discovered languages and rejects unknown keys', () => {
    const [python] = discoverStack(['a.py', 'pyproject.toml']);
    expect(stackLanguageSchema.parse(python)).toEqual(python);
    expect(stackLanguageSchema.safeParse({ ...python, x: 1 }).success).toBe(
      false
    );
  });
});
