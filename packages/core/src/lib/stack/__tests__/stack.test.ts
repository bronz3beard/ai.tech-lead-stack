import {
  discoverStack,
  LANGUAGES,
  manifestText,
  OTHER_EXTENSIONS,
  PARSED_EXTENSIONS,
  stackLanguageSchema,
  stackLine,
} from '../stack';

const rows = (files: string[]) =>
  discoverStack(files).map((l) => [l.label, l.files, l.manifests, l.coverage]);

describe('the language table', () => {
  it('parses TypeScript and JavaScript extensions only', () => {
    expect([...PARSED_EXTENSIONS].sort()).toEqual(
      ['.cjs', '.cts', '.js', '.mjs', '.mts', '.ts', '.tsx'].sort()
    );
  });

  it('pins every language row and gives each extension one language', () => {
    expect(
      LANGUAGES.map((l) => [
        l.id,
        l.extensions.join(' '),
        l.manifests.join(' '),
        l.coverage,
      ])
    ).toEqual([
      [
        'typescript-javascript',
        '.ts .tsx .mts .cts .js .mjs .cjs',
        'package.json tsconfig.json deno.json',
        'parsed',
      ],
      [
        'python',
        '.py',
        'pyproject.toml requirements.txt setup.py setup.cfg Pipfile',
        'rules',
      ],
      ['go', '.go', 'go.mod', 'rules'],
      ['rust', '.rs', 'Cargo.toml', 'rules'],
      [
        'jvm',
        '.java .kt .kts .scala',
        'pom.xml build.gradle build.gradle.kts',
        'rules',
      ],
      ['dotnet', '.cs .fs', '*.csproj *.fsproj *.sln', 'rules'],
      ['ruby', '.rb', 'Gemfile', 'rules'],
      ['php', '.php', 'composer.json', 'rules'],
      ['swift', '.swift', 'Package.swift', 'signals'],
      ['dart', '.dart', 'pubspec.yaml', 'signals'],
      ['elixir', '.ex .exs', 'mix.exs', 'signals'],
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
      ['Python', 2, ['svc/pyproject.toml'], 'rules'],
      ['JVM (Java, Kotlin, Scala)', 1, ['api/build.gradle.kts'], 'rules'],
      ['TypeScript/JavaScript', 1, ['web/package.json'], 'parsed'],
      ['.NET (C#, F#)', 0, ['api/Api.csproj'], 'rules'],
    ]);
  });

  it('is empty without code or manifests, and order-independent', () => {
    expect(discoverStack(['docs/x.md'])).toEqual([]);
    const files = ['b/go.mod', 'a/go.mod', 'b/main.go', 'a/x.rs'];
    expect(discoverStack(files)).toEqual(discoverStack([...files].reverse()));
  });

  it('counts code outside the table as one entry that names its extensions', () => {
    expect(rows(['b.lua', 'a.sh', 'c.LUA', 'x.ipynb'])).toEqual([
      ['Other code (.lua .sh)', 3, [], 'signals'],
    ]);
    const known = new Set(LANGUAGES.flatMap((l) => l.extensions));
    expect([...OTHER_EXTENSIONS].filter((e) => known.has(e))).toEqual([]);
  });

  it('names every language with its file count and how it is read', () => {
    expect(stackLine(discoverStack(['a.ts', 'b.go', 'c.go']))).toBe(
      'Go 2 files (SDK rules), TypeScript/JavaScript 1 file (parsed)'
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
