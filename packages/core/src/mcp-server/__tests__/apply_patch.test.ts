import { CodebaseHandlers } from '../handlers/codebase';
import * as fs from 'fs/promises';
import * as path from 'path';

jest.mock('fs/promises');
// The path guard reads the real file system (tested in
// codebase-index.test.ts); here every path is inside the mocked project.
jest.mock('../../lib/code-index/project', () => ({
  ...jest.requireActual('../../lib/code-index/project'),
  resolveProject: async (input: { clientRoots: () => Promise<string[]> }) => ({
    root: (await input.clientRoots())[0],
    source: 'client root',
    unusedRoots: [],
  }),
  resolveWriteTarget: async (input: { root: string; filePath: string }) => {
    const nodePath = jest.requireActual('path');
    const full = nodePath.resolve(input.root, input.filePath);
    return { full, rel: nodePath.relative(input.root, full) };
  },
}));

describe('CodebaseHandlers.handleApplyPatch', () => {
  const originalCwd = process.cwd;
  let tmpDir = '/mock/target/dir';

  beforeEach(() => {
    jest.clearAllMocks();
    process.cwd = jest.fn().mockReturnValue(tmpDir);
    // No hooks folder unless a test lists one.
    (fs.readdir as jest.Mock).mockRejectedValue(
      Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
    );
  });

  afterAll(() => {
    process.cwd = originalCwd;
  });

  it('successfully applies a patch to an existing file', async () => {
    const handler = new CodebaseHandlers(async () => [tmpDir]);
    const filePath = 'src/test.ts';
    const fullPath = path.resolve(tmpDir, filePath);

    const mockContent = 'line 1\nline 2\nline 3\nline 4\nline 5\n';
    (fs.readFile as jest.Mock).mockImplementation(async (p: string) => {
      if (p === fullPath) return mockContent;
      throw new Error('Not found');
    });

    const patch = `<<<<<<< SEARCH\nline 2\nline 3\n=======\nreplaced 2 and 3\n>>>>>>> REPLACE`;

    const result = await handler.handleApplyPatch({ path: filePath, patch });

    expect(result.isError).toBeFalsy();
    expect(fs.writeFile).toHaveBeenCalledWith(
      fullPath,
      'line 1\nreplaced 2 and 3\nline 4\nline 5\n',
      'utf8'
    );
  });

  it('writes `$&`, `$$` and `$1` of the new text as they are', async () => {
    const handler = new CodebaseHandlers(async () => [tmpDir]);
    const fullPath = path.resolve(tmpDir, 'src/test.ts');
    (fs.readFile as jest.Mock).mockImplementation(async (p: string) => {
      if (p === fullPath) return 'a\nold\nb\n';
      throw new Error('Not found');
    });
    const added = "s.replace(/x/, '[$&] $$ $1 $`');";

    await handler.handleApplyPatch({
      path: 'src/test.ts',
      patch: `<<<<<<< SEARCH\nold\n=======\n${added}\n>>>>>>> REPLACE`,
    });

    expect(fs.writeFile).toHaveBeenCalledWith(
      fullPath,
      `a\n${added}\nb\n`,
      'utf8'
    );
  });

  it.each([
    ['patch', { path: 'src/test.ts', patch: {} }],
    ['patch', { path: 'src/test.ts' }],
    ['path', { path: ['src/test.ts'], patch: 'x' }],
  ])('names a bad %s and changes nothing: %j', async (field, args) => {
    const handler = new CodebaseHandlers(async () => [tmpDir]);

    const result = await handler.handleApplyPatch(args);

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain(`→ at ${field}`);
    expect(fs.writeFile).not.toHaveBeenCalled();
  });

  it('creates a new file when file does not exist and search is empty', async () => {
    const handler = new CodebaseHandlers(async () => [tmpDir]);
    const filePath = 'src/new-file.ts';
    const fullPath = path.resolve(tmpDir, filePath);

    (fs.readFile as jest.Mock).mockImplementation(async () => {
      const error: any = new Error('ENOENT');
      error.code = 'ENOENT';
      throw error;
    });

    const patch = `<<<<<<< SEARCH\n=======\nnew content\n>>>>>>> REPLACE`;

    const result = await handler.handleApplyPatch({ path: filePath, patch });
    console.log('Test 1:', result);
    expect(result.isError).toBeFalsy();
    expect(fs.writeFile).toHaveBeenCalledWith(
      fullPath,
      'new content\n',
      'utf8'
    );
  });

  it('returns a structured error if search text is ambiguous (matches multiple times)', async () => {
    const handler = new CodebaseHandlers(async () => [tmpDir]);
    const filePath = 'src/test.ts';
    const fullPath = path.resolve(tmpDir, filePath);

    const mockContent = 'let a = 1;\nlet a = 1;\n';
    (fs.readFile as jest.Mock).mockImplementation(async (p: string) => {
      if (p === fullPath) return mockContent;
      throw new Error('Not found');
    });

    const patch = `<<<<<<< SEARCH\nlet a = 1;\n=======\nlet a = 2;\n>>>>>>> REPLACE`;

    const result = await handler.handleApplyPatch({ path: filePath, patch });

    expect(result.isError).toBe(true);
    const errorPayload = JSON.parse(result.content[0].text);
    expect(errorPayload.error).toBe('PatchFailed');
    expect(errorPayload.message).toContain('matched 2 times');
  });

  it('returns a structured error if search text is not found', async () => {
    const handler = new CodebaseHandlers(async () => [tmpDir]);
    const filePath = 'src/test.ts';
    const fullPath = path.resolve(tmpDir, filePath);

    const mockContent = 'let a = 1;\n';
    (fs.readFile as jest.Mock).mockImplementation(async (p: string) => {
      if (p === fullPath) return mockContent;
      throw new Error('Not found');
    });

    const patch = `<<<<<<< SEARCH\nlet b = 1;\n=======\nlet b = 2;\n>>>>>>> REPLACE`;

    const result = await handler.handleApplyPatch({ path: filePath, patch });

    expect(result.isError).toBe(true);
    const errorPayload = JSON.parse(result.content[0].text);
    expect(errorPayload.error).toBe('PatchFailed');
    expect(errorPayload.message).toContain('matched 0 times');
  });

  it('triggers human-approval refusal payload for protected paths', async () => {
    const handler = new CodebaseHandlers(async () => [tmpDir]);
    const filePath = 'infra/config.ts';

    // Mock hooks reading
    (fs.readdir as jest.Mock).mockResolvedValue(['protected-paths.json']);
    (fs.readFile as jest.Mock).mockImplementation(async (p: string) => {
      if (p.endsWith('protected-paths.json')) {
        return JSON.stringify({
          id: 'protected-paths',
          appliesToPhase: ['build'],
          condition: { diffContains: ['**/auth/**', 'infra/**'] },
          action: 'require-human-approve',
          message: 'Modifications to protected paths require human approval.',
        });
      }
      throw new Error('Not found');
    });

    const patch = `<<<<<<< SEARCH\nfoo\n=======\nbar\n>>>>>>> REPLACE`;

    const result = await handler.handleApplyPatch({ path: filePath, patch });
    console.log('Test 2:', result);
    // It should NOT be an error (to return the payload gracefully as MCP data),
    // but the content should be a structured refusal.
    expect(result.isError).toBe(false);
    const payload = JSON.parse(result.content[0].text);
    expect(payload.refused).toBe(true);
    expect(payload.escalateTo).toBe('human');
    expect(payload.guardId).toBe('protected-paths');
  });

  describe('protected path glob matching', () => {
    const mockGuard = () => {
      (fs.readdir as jest.Mock).mockResolvedValue(['protected-paths.json']);
      (fs.readFile as jest.Mock).mockImplementation(async (p: string) => {
        if (p.endsWith('protected-paths.json')) {
          return JSON.stringify({
            id: 'protected-paths',
            condition: {
              diffContains: ['**/auth/**', '**/payments/**', 'infra/**'],
            },
            action: 'require-human-approve',
            message: 'Modifications to protected paths require human approval.',
          });
        }
        throw new Error('Not found');
      });
    };
    const patch = `<<<<<<< SEARCH\nfoo\n=======\nbar\n>>>>>>> REPLACE`;

    it.each([
      'auth/session.ts',
      'payments/charge.ts',
      'src/auth/login.ts',
      'src/payments/deep/refund.ts',
      'infra/modules/db.tf',
    ])('refuses to patch protected path %s', async (filePath) => {
      mockGuard();
      const result = await new CodebaseHandlers(async () => [
        tmpDir,
      ]).handleApplyPatch({
        path: filePath,
        patch,
      });

      expect(JSON.parse(result.content[0].text).refused).toBe(true);
    });

    it.each([
      'src/oauth/client.ts',
      'src/authors/list.ts',
      'myinfra/x.tf',
      'docs/infra/x.md',
    ])('does not treat look-alike path %s as protected', async (filePath) => {
      mockGuard();
      const result = await new CodebaseHandlers(async () => [
        tmpDir,
      ]).handleApplyPatch({
        path: filePath,
        patch,
      });

      // Past the guard the handler tries to read the (unmocked) file, so
      // the only thing to assert is that no refusal was produced.
      expect(result.content[0].text).not.toContain('"refused"');
    });
  });
});
