import { parseWorkflow } from '../detect-gates';
import { ciFor } from '../language-checks';
import { languageOf } from '../language-links';
import { runsTest } from '../language-runs';

type Files = Record<string, string>;
/** The command, a test file, the other files, and the folder of the step. */
type Row = [run: string, test: string, files?: Files, dir?: string];
/** Whether the command takes the test in the file. */
function takes([run, test, files = {}, dir = '.']: Row) {
  const text = `on: pull_request\njobs:\n  t:\n    steps:\n      - run: ${JSON.stringify(run)}\n        working-directory: ${dir}\n`;
  const language = languageOf(test)!;
  const { whole } = ciFor({
    language,
    workflows: [parseWorkflow({ file: 'ci.yml', text })],
    otherCi: [],
  });
  expect(whole).toHaveLength(1);
  const texts = Object.entries(files).map(([file, t]) => ({ file, text: t }));
  return runsTest(texts)({ run: whole[0], file: test, language });
}

const SUITE = (inside: string, more = '') =>
  `<phpunit ${more}><testsuites><testsuite name="a">${inside}</testsuite></testsuites><source><exclude><directory>src/x</directory></exclude></source></phpunit>`;
const SLN = (project: string) =>
  `Project("{FAE0}") = "A", "${project}", "{1}"\nEndProject\n`;

it.each<[string, ...Row]>([
  ['the test folder of the step', 'bundle exec rspec', 'spec/a/ask_spec.rb'],
  ['a step in a folder', 'go test ./...', 'svc/ask/ask_test.go', {}, 'svc'],
  ['a package', 'go test ./...', 'ask/ask_test.go', { 'go.mod': 'module x\n' }],
  [
    'a workspace of Rust',
    'cargo test',
    'crates/ask/tests/ask.rs',
    {
      'Cargo.toml': '[workspace]\nmembers = ["crates/*"]\n',
      'crates/ask/Cargo.toml': '[package]\nname = "ask"\n',
    },
  ],
  [
    'every package, asked for',
    'cargo test --workspace',
    'crates/ask/src/lib.rs',
    {
      'Cargo.toml':
        '[package]\nname = "a"\n[workspace]\nmembers = ["crates/ask"]\n',
      'crates/ask/Cargo.toml': '[package]\nname = "ask"\n',
    },
  ],
  [
    'a module of Maven',
    'mvn verify',
    'core/src/test/java/AskTest.java',
    {
      'pom.xml': '<modules>\n  <module>core</module>\n</modules>',
      'core/pom.xml': '<project/>',
    },
  ],
  [
    'a project of Gradle',
    './gradlew check',
    'libs/ask/src/test/kotlin/AskTest.kt',
    {
      'settings.gradle.kts': 'include(":app", ":libs:ask")\n',
      'libs/ask/build.gradle.kts': 'plugins {}\n',
      'build.gradle.kts':
        'dependencies { implementation(libs.x) { exclude(group = "y") } }\n',
    },
  ],
  [
    'Elixir tests with other settings',
    'mix test',
    'test/ask_test.exs',
    {
      'config/test.exs':
        'import Config\nconfig :ex_unit, assert_receive_timeout: 500\nconfig :shop, key: "a"\n',
    },
  ],
  [
    'a project of a solution',
    'dotnet test',
    'tests/Shop.Tests/AskTests.cs',
    {
      'Shop.sln': SLN('tests\\Shop.Tests\\Shop.Tests.csproj'),
      'tests/Shop.Tests/Shop.Tests.csproj': '<Project/>',
    },
  ],
  [
    'a C# project that is named by its file',
    'dotnet test ./tests/Shop.Tests/Shop.Tests.csproj',
    'tests/Shop.Tests/Ai/AskTests.cs',
    { 'tests/Shop.Tests/Shop.Tests.csproj': '<Project/>' },
  ],
  [
    'a C# project that is named from the folder of the step',
    'dotnet test Shop.Tests/Shop.Tests.csproj',
    'tests/Shop.Tests/AskTests.cs',
    { 'tests/Shop.Tests/Shop.Tests.csproj': '<Project/>' },
    'tests',
  ],
  [
    'a project of a solution in another folder',
    'dotnet test src/Shop.sln',
    'src/Shop.Tests/AskTests.cs',
    {
      'src/Shop.sln': SLN('Shop.Tests\\Shop.Tests.csproj'),
      'src/Shop.Tests/Shop.Tests.csproj': '<Project/>',
    },
  ],
  [
    // A C# project takes every file below its folder, so it has to leave these out.
    'tests below the C# project that they test',
    'dotnet test',
    'tests/Shop.Tests/AskTests.cs',
    {
      'Shop.sln': SLN('tests\\Shop.Tests\\Shop.Tests.csproj'),
      'Shop.csproj':
        '<IsTestProject>false</IsTestProject><Compile Remove="tests/**" />',
      'tests/Shop.Tests/Shop.Tests.csproj': '<Project/>',
    },
  ],
  [
    'a suite of PHPUnit',
    'vendor/bin/phpunit',
    'tests/Unit/AskTest.php',
    { 'phpunit.xml.dist': SUITE('<directory>./tests/Unit/</directory>') },
  ],
  [
    'a named folder of PHP tests, which needs no settings',
    'vendor/bin/phpunit tests',
    'tests/Unit/AskTest.php',
  ],
  [
    'a named folder that is in no suite',
    'php artisan test ./tests/Ai/',
    'tests/Ai/AskTest.php',
    { 'phpunit.xml': SUITE('<directory>tests/Unit</directory>') },
  ],
  [
    'a test target of Swift',
    'swift test',
    'Tests/AppTests/AskTests.swift',
    {
      'Package.swift':
        'let p = Package(targets: [.testTarget(name: "AppTests")])',
    },
  ],
  [
    'plain settings',
    'mix test',
    'test/ask_test.exs',
    {
      'test/test_helper.exs': 'ExUnit.start()\n',
      'mix.exs': 'defmodule X do end',
    },
  ],
  [
    'a Gradle project after a comment over many lines',
    './gradlew test',
    'core/src/test/java/AskTest.java',
    {
      'settings.gradle': "/* include 'old' */ include 'core' // the rest\n",
      'core/build.gradle': '/* exclude "**/A*" */\n',
    },
  ],
  [
    'a Spring project that leaves Lombok out of its package',
    'mvn verify',
    'src/test/java/ATest.java',
    {
      'pom.xml':
        '<plugins><plugin><artifactId>spring-boot-maven-plugin</artifactId><configuration><excludes><exclude><artifactId>lombok</artifactId></exclude></excludes></configuration></plugin><plugin><artifactId>maven-deploy-plugin</artifactId><configuration><skip>true</skip></configuration></plugin></plugins>',
    },
  ],
  [
    'a Maven module with a space around its name',
    'mvn verify',
    'core/src/test/java/AskTest.java',
    {
      'pom.xml': '<modules>\n  <module>\n    ./core\n  </module>\n</modules>',
      'core/pom.xml': '<skip>false</skip>',
    },
  ],
  [
    'a Phoenix test, prepared by a longer command of the same name',
    'mix test',
    'test/a_test.exs',
    {
      'mix.exs': 'defp aliases, do: [test: ["ecto.create --quiet", "test"]]\n',
    },
  ],
  [
    'a test next to support files and scripts that leave nothing out',
    'rspec',
    'spec/a_spec.rb',
    {
      'spec/support/web.rb': 'RSpec.configure { |c| c.include Web }\n',
      'gradle/test.gradle': 'test { enabled = false }\n',
    },
  ],
  [
    'a project of a Gradle list over many lines',
    './gradlew test',
    'libs/ask/src/test/kotlin/AskTest.kt',
    {
      'settings.gradle.kts':
        'pluginManagement {\n  includeBuild("build-logic")\n}\nrootProject.name = "shop"\n\ninclude(\n  ":app", // first\n  ":libs:ask",\n)\n',
      'libs/ask/build.gradle.kts': 'plugins {}\n',
    },
  ],
  [
    'a project of a Gradle list without brackets',
    './gradlew test',
    'core/src/test/java/AskTest.java',
    {
      'settings.gradle': "include 'app',\n        'core'\n",
      'core/build.gradle': '',
    },
  ],
  [
    'a project of a solution in the new form',
    'dotnet test',
    'tests/Shop.Tests/AskTests.cs',
    {
      'Shop.slnx':
        '<Solution><Folder Name="/tests/"><Project Path="tests/Shop.Tests/Shop.Tests.csproj" /></Folder></Solution>',
      'tests/Shop.Tests/Shop.Tests.csproj': '<Project/>',
    },
  ],
])('a run takes %s', (_, ...row) => {
  expect(takes(row)).toBe(true);
});

it.each<[string, ...Row]>([
  [
    'a test outside the folder of the step',
    'go test ./...',
    'ask/ask_test.go',
    {},
    'svc',
  ],
  [
    'a name the tool does not look for',
    'bundle exec rspec',
    'test/ask_test.rb',
  ],
  [
    'a class Maven does not take for a test',
    'mvn verify',
    'src/test/java/AskEval.java',
  ],
  ['a folder Go leaves out', 'go test ./...', 'ask/testdata/a_test.go'],
  ['a helper of Rust tests', 'cargo test', 'tests/common/mod.rs'],
  [
    'another Go module',
    'go test ./...',
    'svc/ask/ask_test.go',
    { 'go.mod': 'module x\n', 'svc/go.mod': 'module x/svc\n' },
  ],
  [
    'a Rust package next to the one of the step',
    'cargo test',
    'crates/ask/tests/ask.rs',
    {
      'Cargo.toml':
        '[package]\nname = "a"\n[workspace]\nmembers = ["crates/ask"]\n',
      'crates/ask/Cargo.toml': '[package]\nname = "ask"\n',
    },
  ],
  [
    'a Rust package the workspace leaves out',
    'cargo test',
    'crates/ask/tests/ask.rs',
    {
      'Cargo.toml':
        '[workspace]\nmembers = ["crates/*"]\nexclude = ["crates/ask"]\n',
      'crates/ask/Cargo.toml': '[package]\nname = "ask"\n',
    },
  ],
  [
    'a Maven module in a comment',
    'mvn verify',
    'core/src/test/java/AskTest.java',
    {
      'pom.xml': '<modules><!-- <module>core</module> --></modules>',
      'core/pom.xml': '<project/>',
    },
  ],
  [
    'a Maven module of a profile',
    'mvn verify',
    'core/src/test/java/AskTest.java',
    {
      'pom.xml':
        '<profiles><modules><module>core</module></modules></profiles>',
      'core/pom.xml': '<project/>',
    },
  ],
  [
    'a Gradle project in a comment',
    './gradlew test',
    'core/src/test/java/AskTest.java',
    { 'settings.gradle': "// include ':core'\n", 'core/build.gradle': '' },
  ],
  [
    'a project the solution does not name',
    'dotnet test',
    'tests/Shop.Tests/AskTests.cs',
    {
      'Shop.sln': SLN('src\\Shop\\Shop.csproj'),
      'tests/Shop.Tests/Shop.Tests.csproj': '<Project/>',
    },
  ],
  [
    'a C# project next to the one that is named',
    'dotnet test tests/Shop.Tests/Shop.Tests.csproj',
    'tests/Ask.Tests/AskTests.cs',
    {
      'tests/Shop.Tests/Shop.Tests.csproj': '<Project/>',
      'tests/Ask.Tests/Ask.Tests.csproj': '<Project/>',
    },
  ],
  [
    'a C# project of its own under the one that is named',
    'dotnet test tests/Tests.csproj',
    'tests/Ask/AskTests.cs',
    {
      'tests/Tests.csproj':
        '<Project><ProjectReference Include="Ask\\Ask.csproj" /></Project>',
      'tests/Ask/Ask.csproj': '<Project/>',
    },
  ],
  [
    'a C# project whose file is not there',
    'dotnet test tests/Old.csproj',
    'tests/AskTests.cs',
    { 'tests/Tests.csproj': '<Project/>' },
  ],
  [
    'a project in the folder of the solution that does not name it',
    'dotnet test Shop.sln',
    'AskTests.cs',
    {
      'Shop.sln': SLN('src\\\\Shop\\\\Shop.csproj'),
      'Tests.csproj': '<Project/>',
    },
  ],
  [
    'Elixir tests that the settings of the project leave out',
    'mix test',
    'test/ask_test.exs',
    {
      'config/test.exs':
        'import Config\n\nconfig :ex_unit,\n  capture_log: true,\n  exclude: [:live]\n',
    },
  ],
  [
    'a test at the top of an umbrella',
    'mix test',
    'test/ask_test.exs',
    { 'mix.exs': 'def project, do: [apps_path: "apps"]\n' },
  ],
  [
    'a folder of an umbrella that is no app',
    'mix test',
    'apps/shop/test/ask_test.exs',
    { 'mix.exs': 'def project, do: [apps_path: "apps"]\n' },
  ],
  [
    'an umbrella that names its apps',
    'mix test',
    'apps/shop/test/ask_test.exs',
    {
      'mix.exs': 'def project, do: [apps_path: "apps", apps: [:web]]\n',
      'apps/shop/mix.exs': 'defmodule Shop.MixProject do\nend\n',
    },
  ],
  [
    'Dart tests that are all for the browser',
    'dart test',
    'test/ask_test.dart',
    { 'dart_test.yaml': 'test_on: browser\n' },
  ],
  ['any PHP test without settings', 'vendor/bin/phpunit', 'tests/AskTest.php'],
  [
    'a PHP test outside the named folder',
    'vendor/bin/phpunit tests/Unit',
    'tests/UnitAi/AskTest.php',
    { 'phpunit.xml': SUITE('<directory>tests</directory>') },
  ],
  [
    'a group that the settings of PHPUnit leave out of a named folder',
    'vendor/bin/phpunit tests',
    'tests/AskTest.php',
    {
      'phpunit.xml':
        '<phpunit><groups><exclude><group>ai</group></exclude></groups></phpunit>',
    },
  ],
  [
    'a folder outside the suites of PHPUnit',
    'vendor/bin/phpunit',
    'tests/Ai/AskTest.php',
    { 'phpunit.xml': SUITE('<directory>tests/Unit</directory>') },
  ],
  [
    'what a suite of PHPUnit leaves out',
    'vendor/bin/phpunit',
    'tests/AskTest.php',
    {
      'phpunit.xml': SUITE(
        '<directory>tests</directory><exclude>tests/AskTest.php</exclude>'
      ),
    },
  ],
  [
    'a Swift folder without a target',
    'swift test',
    'Tests/AppTests/AskTests.swift',
    { 'Package.swift': 'let p = Package(targets: [.target(name: "App")])' },
  ],
  // Settings with which a plain run leaves tests out.
  [
    'tests under a tag of .rspec',
    'rspec',
    'spec/a_spec.rb',
    { '.rspec': '--tag ~ai\n' },
  ],
  [
    'tests under a filter of a helper',
    'rspec',
    'spec/a_spec.rb',
    {
      'spec/spec_helper.rb':
        'RSpec.configure { |c| c.filter_run_excluding ai: true }',
    },
  ],
  [
    'tests with a name that a helper leaves out',
    'rspec',
    'spec/llm/a_spec.rb',
    {
      'spec/spec_helper.rb':
        'RSpec.configure do |config|\n  config.exclude_pattern = "spec/llm/**/*_spec.rb"\nend\n',
    },
  ],
  [
    'tests outside the names that a helper asks for',
    'rspec',
    'spec/llm/a_spec.rb',
    {
      'spec/spec_helper.rb':
        'RSpec.configure { |c| c.pattern = "spec/unit/**/*_spec.rb" }\n',
    },
  ],
  [
    'tests under a filter of ExUnit',
    'mix test',
    'test/a_test.exs',
    { 'test/test_helper.exs': 'ExUnit.start(exclude: [:ai])\n' },
  ],
  [
    'skipped Maven tests',
    'mvn verify',
    'src/test/java/ATest.java',
    { 'pom.xml': '<skipTests>true</skipTests>' },
  ],
  [
    'Gradle tests without a class',
    './gradlew test',
    'src/test/java/ATest.java',
    { 'build.gradle': "test {\n  exclude '**/ATest*'\n}\n" },
  ],
  [
    'tests under a tag of Dart',
    'dart test',
    'test/a_test.dart',
    { 'dart_test.yaml': 'exclude_tags: ai\n' },
  ],
  [
    'a switched off test of Rust',
    'cargo test',
    'src/a.rs',
    { 'Cargo.toml': '[lib]\ntest = false\n' },
  ],
  // Names that stand in the settings, but not as a part of the build.
  [
    'a Gradle project in a comment over many lines',
    './gradlew test',
    'legacy/src/test/java/AskTest.java',
    {
      'settings.gradle': "include 'app'\n/*\ninclude 'legacy'\n*/\n",
      'legacy/build.gradle': '',
    },
  ],
  [
    'a build of its own that Gradle only includes',
    './gradlew test',
    'tools/src/test/java/AskTest.java',
    {
      'settings.gradle': "rootProject.name = 'shop'\nincludeBuild 'tools'\n",
      'tools/settings.gradle': "rootProject.name = 'tools'\n",
      'tools/build.gradle': '',
    },
  ],
  [
    'a folder with the name of the whole Gradle build',
    './gradlew test',
    'shop/src/test/java/AskTest.java',
    {
      'settings.gradle': "rootProject.name = 'shop'\n",
      'shop/build.gradle': '',
    },
  ],
  [
    'a Gradle project that is only included on a condition',
    './gradlew test',
    'live/src/test/java/AskTest.java',
    {
      'settings.gradle': "if (System.getenv('KEY')) {\n  include 'live'\n}\n",
      'live/build.gradle': '',
    },
  ],
  [
    'a folder with the name of a Gradle project that is somewhere else',
    './gradlew test',
    'ask/src/test/java/AskTest.java',
    {
      'settings.gradle':
        "include 'ask'\nproject(':ask').projectDir = file('libs/ask')\n",
      'ask/build.gradle': '',
    },
  ],
  [
    'a Rust package that only stands in for another one',
    'cargo test',
    'helper/src/lib.rs',
    {
      'Cargo.toml':
        '[workspace]\nmembers = ["app"]\n\n[patch.crates-io]\nhelper = { path = "helper" }\n',
      'helper/Cargo.toml': '[package]\nname = "helper"\n',
    },
  ],
  [
    'a project in a folder that the solution only shows',
    'dotnet test',
    'tests/AskTests.cs',
    {
      'Shop.sln':
        'Project("{2150}") = "tests", "tests", "{1}"\nEndProject\n' +
        SLN('src\\Shop.csproj'),
      'tests/Tests.csproj': '<Project/>',
    },
  ],
  [
    'a Maven project that is only a dependency',
    'mvn verify',
    'legacy/src/test/java/AskTest.java',
    {
      'pom.xml':
        '<project><modules><module>app</module></modules><dependency><artifactId>legacy</artifactId></dependency></project>',
      'legacy/pom.xml': '<project/>',
    },
  ],
  [
    'tests that surefire skips',
    'mvn verify',
    'src/test/java/ATest.java',
    {
      'pom.xml':
        '<artifactId>maven-surefire-plugin</artifactId><configuration><skip> true </skip></configuration>',
    },
  ],
  [
    'tests that surefire leaves out',
    'mvn verify',
    'src/test/java/ATest.java',
    {
      'pom.xml':
        '<plugins><plugin><artifactId>x</artifactId></plugin><plugin><artifactId>maven-surefire-plugin</artifactId><configuration><excludes><exclude>**/A*</exclude></excludes></configuration></plugin></plugins>',
    },
  ],
  [
    'tests that are switched off between two patterns with comment signs',
    './gradlew test',
    'src/test/java/ATest.java',
    {
      'build.gradle':
        "files('libs/*.jar')\ntest { enabled = false }\nfiles('**/x')\n",
    },
  ],
  // The same, from a file that is not in a folder above the test.
  [
    'tests under a tag of .rspec-local',
    'rspec',
    'spec/a_spec.rb',
    { '.rspec-local': '--tag ~ai\n' },
  ],
  [
    'tests under a filter of a support file',
    'rspec',
    'spec/a_spec.rb',
    {
      'spec/support/ai.rb':
        'RSpec.configure { |c| c.filter_run_excluding ai: true }',
    },
  ],
  [
    'what the Maven settings leave out',
    'mvn verify',
    'src/test/java/ATest.java',
    { 'pom.xml': '<project/>', '.mvn/maven.config': '-DskipTests\n' },
  ],
  [
    'tests that a parent in another folder skips',
    'mvn verify',
    'src/test/java/ATest.java',
    {
      'pom.xml': '<parent><relativePath>build/pom.xml</relativePath></parent>',
      'build/pom.xml':
        '<packaging>pom</packaging>\n<skipTests>true</skipTests>',
    },
  ],
  [
    'tests that a Gradle script of its own leaves out',
    './gradlew test',
    'src/test/java/ATest.java',
    {
      'build.gradle': "apply from: 'gradle/test.gradle'\n",
      'gradle/test.gradle': 'test { enabled = false }\n',
    },
  ],
  [
    'tests that a Gradle plugin of the project leaves out',
    './gradlew test',
    'src/test/java/ATest.java',
    {
      'buildSrc/src/main/java/Conventions.java':
        'class Conventions { void a(Test t) { t.exclude("**/A*"); } }\n',
    },
  ],
  [
    'tests that their own C# project leaves out',
    'dotnet test',
    'tests/Shop.Tests/AskTests.cs',
    {
      'Shop.sln': SLN('tests\\Shop.Tests\\Shop.Tests.csproj'),
      'Shop.csproj': '<Project/>',
      'tests/Shop.Tests/Shop.Tests.csproj': '<Compile Remove="Ask*.cs" />',
    },
  ],
  [
    'tests that the settings above all C# projects leave out',
    'dotnet test',
    'tests/Shop.Tests/AskTests.cs',
    {
      'Shop.sln': SLN('tests\\Shop.Tests\\Shop.Tests.csproj'),
      'Directory.Build.props': '<Compile Remove="Ask*.cs" />',
      'tests/Shop.Tests/Shop.Tests.csproj': '<Project/>',
    },
  ],
  [
    'tests under a filter for all C# projects',
    'dotnet test',
    'tests/ATests.cs',
    {
      'Directory.Build.targets':
        '<VSTestTestCaseFilter>kind=fast</VSTestTestCaseFilter>',
    },
  ],
  [
    'tests under a filter of nextest',
    'cargo nextest run',
    'tests/a.rs',
    { '.config/nextest.toml': '[profile.default]\ndefault-filter = "x"\n' },
  ],
  [
    'tests that a setting above the folder of the step leaves out',
    'mvn verify',
    'svc/src/test/java/ATest.java',
    { 'pom.xml': '<skipTests>true</skipTests>', 'svc/pom.xml': '<project/>' },
    'svc',
  ],
  [
    'tests of Elixir, where the command is a name for something else',
    'mix test',
    'test/a_test.exs',
    { 'mix.exs': 'defp aliases, do: [test: ["ecto.create", "credo"]]\n' },
  ],
])('a run does not surely take %s', (_, ...row) => {
  expect(takes(row)).toBe(false);
});

it('stays fast on hostile 1 MB settings', () => {
  const asks: [string, string, string, string][] = [
    ['mvn verify', 'core/src/test/java/ATest.java', 'pom.xml', 'core/pom.xml'],
    [
      './gradlew test',
      'a/src/test/java/A.java',
      'settings.gradle',
      'a/build.gradle',
    ],
    ['cargo test', 'a/tests/a.rs', 'Cargo.toml', 'a/Cargo.toml'],
    ['dotnet test', 'a/A.cs', 'A.sln', 'a/A.csproj'],
    ['vendor/bin/phpunit', 'tests/ATest.php', 'phpunit.xml', '.rspec'],
    ['mix test', 'test/a_test.exs', 'mix.exs', 'test/test_helper.exs'],
    ['rspec', 'spec/a_spec.rb', '.rspec', 'spec/support/a.rb'],
    ['cargo test', 'tests/a.rs', 'Cargo.toml', '.config/nextest.toml'],
  ];
  const parts = [
    ' ',
    '\n',
    '"',
    '<!--',
    '<profiles>',
    '<testsuites>',
    '<directory>',
    '<directory> ',
    '#',
    ' //',
    'a/',
    '\\',
    'exclude ',
    '/*',
    '/* */',
    '<module>',
    'include "a",',
    'include\n',
    '{',
    'members = [',
    'members = ["a",',
    '<skip>',
    '[package]\n',
    'test: [',
  ];
  for (const [run, test, one, two] of asks)
    for (const part of parts) {
      const text = part.repeat(1_000_000 / part.length);
      // Not the time on the clock: other programs may keep the machine busy.
      const started = process.cpuUsage();
      takes([run, test, { [one]: text, [two]: text }]);
      const { user, system } = process.cpuUsage(started);
      expect((user + system) / 1000).toBeLessThan(8_000);
    }
}, 120_000);
