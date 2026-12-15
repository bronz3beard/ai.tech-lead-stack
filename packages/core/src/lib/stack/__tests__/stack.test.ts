import { LANGUAGES, SCANNED_EXTENSIONS } from '../stack';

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
