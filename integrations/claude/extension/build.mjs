#!/usr/bin/env node
/**
 * Builds the Claude Desktop extension: one `.mcpb` file (a zip) that the app
 * installs on double-click and runs on its own Node, so the person installs
 * nothing. It holds the npm package's files, its production dependencies from
 * the committed lockfile, and manifest.json. Run `pnpm run mcp:build` first.
 * Usage: node integrations/claude/extension/build.mjs [outFile]
 *        (default: .tmp/tech-lead-stack.mcpb)
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, '../../..');
const AdmZip = createRequire(path.join(ROOT, 'packages/core/package.json'))(
  'adm-zip'
);
// Everything pnpm needs to install exactly what the lockfile names.
const INSTALL_INPUTS = [
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'packages/core/package.json',
];

/** Production dependencies, installed beside copies of the manifests. */
function installDependencies(dir) {
  for (const file of INSTALL_INPUTS) {
    fs.mkdirSync(path.join(dir, path.dirname(file)), { recursive: true });
    fs.copyFileSync(path.join(ROOT, file), path.join(dir, file));
  }
  execFileSync(
    'pnpm',
    [
      '--filter',
      'tech-lead-stack',
      'install',
      '--prod',
      '--frozen-lockfile',
      '--prefer-offline',
      '--ignore-scripts',
      // Real folders, not pnpm's links: a zip cannot carry those.
      '--config.node-linker=hoisted',
      // The build machine's Node is not the Node the app will use.
      '--config.engine-strict=false',
    ],
    { cwd: dir, stdio: ['ignore', 'ignore', 'inherit'] }
  );
}

/** Removes `.bin` folders (links the app never runs) and fails on any link. */
function withoutLinks(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.name === '.bin') fs.rmSync(full, { recursive: true });
    else if (entry.isSymbolicLink())
      throw new Error(`${full} is a link; the extension must hold real files`);
    else if (entry.isDirectory()) withoutLinks(full);
  }
}

function build(outFile) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'tls-mcpb-build-'));
  try {
    const bundle = path.join(work, 'bundle');
    const deps = path.join(work, 'deps');
    execFileSync(
      process.execPath,
      [path.join(ROOT, 'scripts/stage-npm-package.mjs'), bundle],
      { stdio: ['ignore', 'ignore', 'inherit'] }
    );
    installDependencies(deps);
    // Two folders, never merged: the core package's own versions sit beside
    // the server, where Node looks first, and leave the shared ones alone.
    fs.cpSync(
      path.join(deps, 'node_modules'),
      path.join(bundle, 'node_modules'),
      { recursive: true }
    );
    const own = path.join(deps, 'packages/core/node_modules');
    if (fs.existsSync(own))
      fs.cpSync(own, path.join(bundle, 'dist/node_modules'), {
        recursive: true,
      });
    withoutLinks(bundle);

    for (const file of ['start.mjs', 'settings.mjs'])
      fs.copyFileSync(path.join(here, file), path.join(bundle, file));
    const manifest = JSON.parse(
      fs.readFileSync(path.join(here, 'manifest.json'), 'utf8')
    );
    const { version, author } = JSON.parse(
      fs.readFileSync(path.join(ROOT, 'packages/core/package.json'), 'utf8')
    );
    Object.assign(manifest, { version, author: { name: author } });
    fs.writeFileSync(
      path.join(bundle, 'manifest.json'),
      `${JSON.stringify(manifest, null, 2)}\n`
    );

    const zip = new AdmZip();
    zip.addLocalFolder(bundle);
    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    zip.writeZip(outFile);
    const size = (fs.statSync(outFile).size / 1024 / 1024).toFixed(1);
    console.log(`Built ${outFile} (${size} MB, v${manifest.version})`);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

try {
  build(
    path.resolve(
      process.argv[2] ?? path.join(ROOT, '.tmp/tech-lead-stack.mcpb')
    )
  );
} catch (error) {
  console.error(`build extension: ${error.message}`);
  process.exit(1);
}
