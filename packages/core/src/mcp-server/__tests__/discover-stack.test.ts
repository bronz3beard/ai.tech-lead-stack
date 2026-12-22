/** @jest-environment node */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { CodebaseHandlers } from '../handlers/codebase';

const text = (r: { content: { text: string }[] }) => r.content[0].text;

describe('discover_stack', () => {
  let root: string;
  beforeAll(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'mcp-stack-'));
    await mkdir(path.join(root, 'svc'));
    await writeFile(path.join(root, 'svc/app.py'), 'import openai');
    await writeFile(path.join(root, 'svc/pyproject.toml'), '');
  });
  afterAll(() => rm(root, { recursive: true, force: true }));

  it('returns the summary line and the stack, never file contents', async () => {
    const r = await new CodebaseHandlers().handleDiscoverStack({ root });
    expect(r.isError).toBe(false);
    expect(JSON.parse(text(r))).toEqual({
      summary: 'Python 1 file (not scanned)',
      stack: [
        {
          id: 'python',
          label: 'Python',
          files: 1,
          manifests: ['svc/pyproject.toml'],
          scanned: false,
        },
      ],
    });
    expect(text(r)).not.toContain('openai');
  });

  it('defaults to the resolved client project, then INIT_CWD, not the server cwd', async () => {
    const summary = async (h: CodebaseHandlers) =>
      JSON.parse(text(await h.handleDiscoverStack({}))).summary;
    const saved = process.env.INIT_CWD;
    try {
      // npm --prefix runs the server in the toolbox; INIT_CWD is the caller.
      process.env.INIT_CWD = root;
      expect(await summary(new CodebaseHandlers(async () => []))).toBe(
        'Python 1 file (not scanned)'
      );
      process.env.INIT_CWD = os.tmpdir();
      expect(await summary(new CodebaseHandlers(async () => [root]))).toBe(
        'Python 1 file (not scanned)'
      );
    } finally {
      if (saved === undefined) delete process.env.INIT_CWD;
      else process.env.INIT_CWD = saved;
    }
  });

  it('rejects a root that is not a string, and a folder that is missing', async () => {
    const handlers = new CodebaseHandlers();
    const bad = await handlers.handleDiscoverStack({ root: 3 });
    expect(bad.isError).toBe(true);
    expect(text(bad)).toMatch(/^discover_stack: /);
    const missing = await handlers.handleDiscoverStack({
      root: path.join(root, 'nope'),
    });
    expect(missing.isError).toBe(true);
    expect(text(missing)).toMatch(/ENOENT/);
  });
});
