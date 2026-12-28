import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { isTestPath, walk } from '../walk';

const FILES = [
  'src/b.mjs',
  'src/a.ts',
  'src/__tests__/a.test.ts',
  'src/c.spec.ts',
  'src/d.test.ts',
  'node_modules/x/i.js',
  'dist/out.js',
  '.git/hooks/h.js',
  '.next/x.js',
  '.ai/skills/s.md',
  '.ai/skills/README.md',
  'docs/x.md',
  'tools/x.py',
  'tools/y.py',
  'svc/main.go',
  'svc/go.mod',
  '.venv/lib/site.py',
  'svc/vendor/dep.go',
  'svc/main_test.go',
  'svc/tests/helper.py',
  'tools/run.lua',
  'package.json',
  'packages/x/package.json',
  'node_modules/y/package.json',
  'Makefile',
  'node_modules/z/Makefile',
  'evals/run.py',
  'evals/cases.json',
  'evals/chat.ipynb',
  'config/promptfooconfig.yaml',
  '.mocharc.yml',
];

describe('walk', () => {
  let root: string;
  beforeAll(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'eh-walk-'));
    for (const f of FILES) {
      await mkdir(path.dirname(path.join(root, f)), { recursive: true });
      await writeFile(path.join(root, f), '');
    }
  });
  afterAll(() => rm(root, { recursive: true, force: true }));

  it('lists code, test, manifest and prompt files sorted, skipping build and dependency dirs', async () => {
    const { stack, ...lists } = await walk(root);
    expect(lists).toEqual({
      code: ['src/a.ts', 'src/b.mjs'],
      unparsed: [
        'evals/run.py',
        'svc/main.go',
        'tools/run.lua',
        'tools/x.py',
        'tools/y.py',
      ],
      unparsedTests: ['svc/main_test.go', 'svc/tests/helper.py'],
      tests: ['src/__tests__/a.test.ts', 'src/c.spec.ts', 'src/d.test.ts'],
      manifests: ['package.json', 'packages/x/package.json'],
      pythonConfigs: [],
      prompts: ['.ai/skills/README.md', '.ai/skills/s.md'],
      evalFiles: [
        'config/promptfooconfig.yaml',
        'evals/chat.ipynb',
        'evals/run.py',
      ],
      taskFiles: ['Makefile'],
      testSettings: ['.mocharc.yml'],
      skipped: [],
    });
    expect(stack.map((l) => [l.id, l.files, l.manifests])).toEqual([
      ['typescript-javascript', 5, ['package.json', 'packages/x/package.json']],
      ['python', 4, []],
      ['go', 2, ['svc/go.mod']],
      ['other', 1, []],
    ]);
  });

  it('knows the test names of each language, and only those', () => {
    const tests =
      'test_a.py a_test.go conftest.py OpenAITest.kt LLMTests.cs AppTest.java ApiTests.cs AppIT.java a_spec.rb a_test.exs tests/a.rs src/test/java/A.java';
    const code = 'latest.py contest.go attest.rb Attestation.java UNIT.java';
    expect(tests.split(' ').filter((f) => !isTestPath(f))).toEqual([]);
    expect(code.split(' ').filter(isTestPath)).toEqual([]);
  });
});
