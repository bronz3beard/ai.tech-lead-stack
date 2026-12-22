import { describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { detectAuthWall, outputDirOf } from '../visual-verifier.mjs';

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

  it('defaults to .tls/output/visual-verifier/<branch>, ignored by git', () => {
    const root = project();
    const args = ['http://localhost:3000'];
    assert.strictEqual(
      outputDirOf(args, { root, branch: 'feat-login' }),
      path.join(root, '.tls/output/visual-verifier/feat-login')
    );
    const ignore = path.join(root, '.tls/.gitignore');
    assert.strictEqual(fs.readFileSync(ignore, 'utf8'), '*\n');
    assert.deepStrictEqual(args, ['http://localhost:3000']);
    // An existing ignore file is kept as it is.
    fs.writeFileSync(ignore, '*\n!keep\n');
    outputDirOf([], { root, branch: 'feat-login' });
    assert.strictEqual(fs.readFileSync(ignore, 'utf8'), '*\n!keep\n');
  });

  it('takes --out-dir as given and writes nothing', () => {
    const root = project();
    const args = ['--out-dir', 'shots', 'http://localhost:3000'];
    assert.strictEqual(outputDirOf(args, { root, branch: 'b' }), 'shots');
    assert.deepStrictEqual(args, ['http://localhost:3000']);
    assert.ok(!fs.existsSync(path.join(root, '.tls')));
  });
});
