import { describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  detectAuthWall,
  outcome,
  outputDirOf,
  saveShot,
} from '../visual-verifier.mjs';

describe('detectAuthWall', () => {
  it('should return false for benign path additions like /permits -> /permits/authored-by/me', async () => {
    const reason = await detectAuthWall({
      requestedUrl: 'http://localhost:3000/permits',
      finalUrl: 'http://localhost:3000/permits/authored-by/me',
      page: { locator: () => ({ count: async () => 0 }), evaluate: async () => false },
      httpStatus: 200
    });
    assert.strictEqual(reason, null);
  });

  it('should return false for query string additions', async () => {
    const reason = await detectAuthWall({
      requestedUrl: 'http://localhost:3000/admin',
      finalUrl: 'http://localhost:3000/admin?session=abc',
      page: { locator: () => ({ count: async () => 0 }), evaluate: async () => false },
      httpStatus: 200
    });
    assert.strictEqual(reason, null);
  });

  it('should return false for fragment additions', async () => {
    const reason = await detectAuthWall({
      requestedUrl: 'http://localhost:3000/tables',
      finalUrl: 'http://localhost:3000/tables#oauth-widget',
      page: { locator: () => ({ count: async () => 0 }), evaluate: async () => false },
      httpStatus: 200
    });
    assert.strictEqual(reason, null);
  });

  it('should return true for redirect to /login', async () => {
    const reason = await detectAuthWall({
      requestedUrl: 'http://localhost:3000/dashboard',
      finalUrl: 'http://localhost:3000/login',
      page: { locator: () => ({ count: async () => 0 }), evaluate: async () => false },
      httpStatus: 200
    });
    assert.strictEqual(reason, 'auth_wall');
  });

  it('should return true for SPA with DOM signal (password field)', async () => {
    const reason = await detectAuthWall({
      requestedUrl: 'http://localhost:3000/dashboard',
      finalUrl: 'http://localhost:3000/dashboard',
      page: { locator: () => ({ count: async () => 1 }), evaluate: async () => false },
      httpStatus: 200
    });
    assert.strictEqual(reason, 'auth_wall');
  });

  it('should return true for 403 HTTP status', async () => {
    const reason = await detectAuthWall({
      requestedUrl: 'http://localhost:3000/dashboard',
      finalUrl: 'http://localhost:3000/dashboard',
      page: { locator: () => ({ count: async () => 0 }), evaluate: async () => false },
      httpStatus: 403
    });
    assert.strictEqual(reason, 'auth_wall');
  });

  it('should return target_unreachable for 404', async () => {
    const reason = await detectAuthWall({
      requestedUrl: 'http://localhost:3000/dashboard',
      finalUrl: 'http://localhost:3000/dashboard',
      page: { locator: () => ({ count: async () => 0 }), evaluate: async () => false },
      httpStatus: 404
    });
    assert.strictEqual(reason, 'target_unreachable');
  });
});

// Screenshots go to the project, never under `.ai`: in a linked project that
// is a toolbox clone every linked project shares.
describe('outputDirOf', () => {
  const project = () => fs.mkdtempSync(path.join(os.tmpdir(), 'vv-out-'));
  // Like Playwright's page: writes to `path` when given, returns the bytes.
  const page = {
    screenshot: async (options) => {
      if (options.path) fs.writeFileSync(options.path, 'PNG');
      return Buffer.from('PNG');
    },
  };

  it('defaults to .tls/output/visual-verifier/<branch>, ignored by git', async () => {
    const root = project();
    const args = ['http://localhost:3000'];
    const dir = outputDirOf(args, { root, branch: 'feat-login' });
    assert.strictEqual(
      dir,
      path.join(root, '.tls/output/visual-verifier/feat-login')
    );
    assert.deepStrictEqual(args, ['http://localhost:3000']);
    const shot = await saveShot({ page, root, dir, name: 'desktop.png' });
    assert.strictEqual(fs.readFileSync(shot, 'utf8'), 'PNG');
    const ignore = path.join(root, '.tls/.gitignore');
    assert.strictEqual(fs.readFileSync(ignore, 'utf8'), '*\n');
    // An existing ignore file is kept as it is.
    fs.writeFileSync(ignore, '*\n!keep\n');
    await saveShot({ page, root, dir, name: 'mobile.png' });
    assert.strictEqual(fs.readFileSync(ignore, 'utf8'), '*\n!keep\n');
  });

  it('replaces a link at a screenshot instead of writing through it', async () => {
    const root = project();
    const dir = outputDirOf([], { root, branch: 'b' });
    const victim = path.join(project(), 'victim.txt');
    fs.writeFileSync(victim, 'keep me');
    fs.mkdirSync(dir, { recursive: true });
    fs.symlinkSync(victim, path.join(dir, 'desktop.png'));
    await saveShot({ page, root, dir, name: 'desktop.png' });
    assert.strictEqual(fs.readFileSync(victim, 'utf8'), 'keep me');
    assert.ok(!fs.lstatSync(path.join(dir, 'desktop.png')).isSymbolicLink());
  });

  it('writes nothing into a .tls that is a link to another folder', async () => {
    const root = project();
    const elsewhere = project();
    fs.symlinkSync(elsewhere, path.join(root, '.tls'));
    const dir = outputDirOf([], { root, branch: 'b' });
    await assert.rejects(
      saveShot({ page, root, dir, name: 'desktop.png' }),
      /\.tls is a link or a file, not a folder: remove or rename it/
    );
    assert.deepStrictEqual(fs.readdirSync(elsewhere), []);
  });

  it('takes --out-dir as given and writes nothing', () => {
    const root = project();
    const args = ['--out-dir', 'shots', 'http://localhost:3000'];
    assert.strictEqual(outputDirOf(args, { root, branch: 'b' }), 'shots');
    assert.deepStrictEqual(args, ['http://localhost:3000']);
    assert.ok(!fs.existsSync(path.join(root, '.tls')));
  });
});

// The exit codes are kept (no 2 in this tool's contract); a run that captured
// nothing because a save failed names the plain reason in the manifest.
describe('outcome', () => {
  const run = (over) => ({
    total: 3,
    captured: 0,
    anyAuthWall: false,
    anyUnreachable: false,
    authMode: 'none',
    firstError: null,
    ...over,
  });
  it('keeps the existing statuses and exit codes', () => {
    assert.deepStrictEqual(outcome(run({ captured: 3 })), {
      status: 'ok',
      reason: null,
      code: 0,
    });
    assert.strictEqual(outcome(run({ captured: 1 })).code, 10);
    assert.deepStrictEqual(outcome(run({ anyAuthWall: true })), {
      status: 'blocked',
      reason: 'no_auth_supplied',
      code: 20,
    });
    assert.strictEqual(outcome(run({ anyUnreachable: true })).code, 40);
  });

  it('names the error that stopped every capture, such as a refused .tls', () => {
    const firstError =
      '/p/.tls is a link or a file, not a folder: remove or rename it, then try again';
    assert.deepStrictEqual(outcome(run({ firstError })), {
      status: 'failed',
      reason: firstError,
      code: 1,
    });
  });
});
