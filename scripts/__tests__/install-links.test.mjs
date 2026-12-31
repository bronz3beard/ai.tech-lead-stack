// The one-click buttons and download links in docs/easy-setup.md. The buttons
// carry their settings encoded, so nobody would see a wrong one by reading.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..'
);
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const page = read('docs/easy-setup.md');
const releaseWorkflow = read('.github/workflows/release.yml');
const published = JSON.parse(read('packages/core/package.json'))
  .repository.url.replace(/^git\+/, '')
  .replace(/\.git$/, '');

const linksStarting = (start) =>
  [...page.matchAll(/\]\((https:[^)\s]+)\)/g)]
    .map((match) => new URL(match[1]))
    .filter((url) => url.href.startsWith(start));

const cursorServers = () =>
  linksStarting('https://cursor.com/en/install-mcp').map((url) => ({
    name: url.searchParams.get('name'),
    ...JSON.parse(
      Buffer.from(url.searchParams.get('config'), 'base64').toString('utf8')
    ),
  }));

const vsCodeServers = () =>
  linksStarting('https://vscode.dev/redirect').map((url) => {
    const app = url.searchParams.get('url');
    assert.ok(app.startsWith('vscode:mcp/install?'), app);
    return JSON.parse(decodeURIComponent(app.slice(app.indexOf('?') + 1)));
  });

/** The packs each button row adds, in the order the page lists them. */
const ROWS = ['hr,pm,design', 'hr', 'pm', 'design'];

for (const [editor, servers] of [
  ['Cursor', cursorServers],
  ['VS Code', vsCodeServers],
])
  test(`each ${editor} button adds the server with the packs its row names`, () => {
    assert.deepEqual(
      servers(),
      ROWS.map((packs) => ({
        name: 'tls',
        command: 'npx',
        args: ['-y', 'tech-lead-stack'],
        env: { TLS_PACKS: packs },
      }))
    );
  });

test('each download is a file the release workflow uploads', () => {
  const downloads = linksStarting(`${published}/releases/download/`);
  assert.ok(downloads.length >= 2, 'no download links');
  for (const url of downloads) {
    const [tag, file] = url.pathname.split('/').slice(-2);
    assert.equal(tag, 'desktop', url.href);
    assert.match(
      releaseWorkflow,
      new RegExp(`gh release upload desktop .*release-assets/${file}\\b`)
    );
  }
});

test('the page says what Cursor and VS Code need first', () => {
  assert.match(page, /Node\.js\s+26/);
});

test('the README sends people who are not developers to the page', () => {
  const readme = read('README.md');
  const at = readme.indexOf('## Not a developer? Start here');
  assert.ok(at > 0 && at < readme.indexOf("## What's in this repository"));
  assert.ok(readme.slice(at).includes('](docs/easy-setup.md)'));
});
