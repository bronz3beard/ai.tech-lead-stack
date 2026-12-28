import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { mayCheckPrompt } from '../prompt-evidence';
import { runHarness } from '../run-harness';
import { ladderV1 } from './fixtures/inputs';

const PROMPT = '.claude/agents/triage.md';

/** The prompt's CL-TYPE in a repository with these other files. */
async function check(files: Record<string, string>) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'eh-evidence-'));
  const all = { [PROMPT]: '---\nname: triage\n---\nSort it.\n', ...files };
  try {
    for (const [file, text] of Object.entries(all)) {
      await mkdir(path.dirname(path.join(root, file)), { recursive: true });
      await writeFile(path.join(root, file), text);
    }
    const graph = await runHarness({
      root,
      mode: 'script-only',
      ladder: ladderV1,
      now: new Date('2026-12-24T00:00:00Z'),
    });
    const prompt = graph.touchpoints.find((t) => t.class === 'prompt')!;
    const gap = graph.gaps.some((g) => g.requirement === 'CL-TYPE');
    const unknown = prompt.unknown.includes('control:CL-TYPE');
    expect(prompt.present).toEqual([]);
    expect(gap).toBe(!unknown);
    return { mark: unknown ? '?' : '✗', graph };
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
const pkg = { 'package.json': '{}' };

describe('a prompt’s missing check, beside code in another language', () => {
  it.each<[string, Record<string, string>, string]>([
    ['an unrelated Python file', { ...pkg, 'a.py': 'print("hi")\n' }, '✗'],
    [
      'a Python test that names the folder',
      { ...pkg, 'tests/test_a.py': 'D = ROOT / ".claude" / "agents"\n' },
      '?',
    ],
    [
      'the folder named only in a comment',
      { ...pkg, 'tests/test_a.py': '# reads .claude/agents\nx = 1\n' },
      '✗',
    ],
    [
      'a Python test that lists files by pattern',
      { ...pkg, 'tests/test_a.py': 'for f in ROOT.rglob("*.md"): check(f)\n' },
      '?',
    ],
    [
      'a Python file too large to read',
      { ...pkg, 'data.py': `x = 1\n${'#'.repeat(1_000_001)}` },
      '?',
    ],
    ['no package.json', { 'a.py': 'print("hi")\n' }, '?'],
  ])('%s', async (_label, files, expected) => {
    expect((await check(files)).mark).toBe(expected);
  });

  it('reads test files for this only: no touchpoint, not counted as code', async () => {
    const { graph } = await check({
      ...pkg,
      'tests/test_a.py': 'import ollama\nollama.chat(model="m")\n',
    });
    expect(graph.touchpoints.map((t) => t.class)).toEqual(['prompt']);
    expect(graph.filesRead).toBe(0);
  });
});

describe('mayCheckPrompt', () => {
  const may = (file: string, text: string, prompt = PROMPT) =>
    mayCheckPrompt({ texts: [{ file, text }], unread: [] })(prompt);

  it.each([
    ['a.py', 'open("triage.md")'],
    ['a.py', 'open(f"{ROOT}/.claude/agents/{name}")'],
    ['a.py', 'run("lint --dir=agents")'],
    ['a.py', 'os.listdir(ROOT)'],
    ['a.rb', 'Dir["**/*.md"].each { |f| check(f) }'],
    ['a_test.go', 'filepath.WalkDir(root, check)'],
    ['ATest.java', 'Files.walk(root).forEach(this::check);'],
    ['A.cs', 'Directory.EnumerateFiles(root, "*.md");'],
    ['a.php', '$files = glob("*.md");'],
    ['a.rs', 'for e in fs::read_dir(root)? {}'],
    ['a.rs', 'for e in WalkDir::new(env!("ROOT")) {}'],
    ['a.rs', 'for e in ignore::WalkBuilder::new(root).build() {}'],
    ['a.php', 'foreach (File::allFiles(base_path()) as $f) {}'],
    ['a.php', '$f = Finder::create()->files()->in($root);'],
    ['a.php', 'foreach (new FilesystemIterator($root) as $f) {}'],
    ['a.rb', 'ROOT.glob "**/*.md" do |f|\n  check f\nend'],
    ['a.rb', 'ROOT.children.each { |d| d.each_child { |f| check f } }'],
    ['a.kt', 'val fs = root.listFiles { f -> f.extension == "md" }'],
    ['a.scala', 'val fs = root.listFiles.filter(ok)'],
    ['A.cs', 'foreach (var d in Directory.EnumerateDirectories(root)) {}'],
    ['a.go', 'm, _ := doublestar.FilepathGlob(root + "/**/*.md")'],
    ['a.go', 'names, _ := f.Readdirnames(-1)'],
    ['a.go', '//go:embed all:prompts\nvar files embed.FS'],
    ['a.go', 'var (\n\t//go:embed .claude/agents/*.md\n\tfiles embed.FS\n)'],
    ['a.go', '//go:embed triage.md\nvar text string'],
    ['A.java', 'Files\n    .list(root)'],
    ['A.java', 'loader.getResources("classpath*:**/*.md")'],
    [
      'a.py',
      'from os import (\n  path,\n  walk,\n)\nfor d in walk(ROOT): pass',
    ],
    ['a.py', 'run(["git", "ls-files", "*.md"])'],
    ['a.py', 'from os import path, walk\nfor d in walk(ROOT): pass'],
    ['a.php', "#[TestWith(['.claude/agents/triage.md'])]"],
    ['a.php', '$cmd = "lint\n  .claude/agents";'],
    ['a.php', '$cmd = <<<SH\nlint .claude/agents\nSH;'],
    ['a.rs', 'const L: &str = "\n  .claude/agents\n";'],
    ['a.rb', 'cmd = <<~SH\n  lint .claude/agents\nSH'],
    ['a.rb', 'D = File.join(ROOT, *%w[.claude agents])'],
    ['a.py', 'p = f"{os.path.join(root, ".claude", "agents")}"'],
  ])('may: %s %s', (file, text) => {
    expect(may(file, text)).toBe(true);
  });

  it.each([
    ['a.py', 'x = "management"'],
    ['a.py', 'for n in ast.walk(tree): pass'],
    ['a.py', 'note = "rglob(x)"'],
    ['a.py', 'def walk(node):\n  for c in node.children: walk(c)'],
    ['a.py', 'agents = [a for a in agents]'],
    ['a.php', '# reads .claude/agents'],
    ['a.go', '//go:embed version.txt\nvar Version string'],
    ['A.kt', 'context.getResources().getString(R.string.app_name)'],
    ['a.py', 'def f(self): self.walk(c)'],
    ['a.rs', 'let r = self::agents::run.await;'],
    ['a.php', '$x = $dir[0];'],
    ['run.lua', 'open(".claude/agents/triage.md")'],
  ])('cannot: %s %s', (file, text) => {
    expect(may(file, text)).toBe(false);
  });

  it('counts an unread file only in a language read by SDK rules', () => {
    const unread = (file: string) =>
      mayCheckPrompt({ texts: [], unread: [file] })(PROMPT);
    expect([unread('big.py'), unread('big.lua')]).toEqual([true, false]);
  });

  it('stays fast on a hostile 1 MB file', () => {
    const { user } = process.cpuUsage();
    for (const part of [
      'walk ',
      'Dir ',
      'read_',
      '"a/',
      'enumerateFiles',
      'import ',
      '%w[',
      'import (',
      'files ',
      '//go:embed a ',
      'a.',
      './',
      "'a",
    ])
      may('a.py', part.repeat(1_000_000 / part.length));
    // The time of this process, so that a busy machine does not count.
    expect(process.cpuUsage().user - user).toBeLessThan(10 * 2_000_000);
  });
});
