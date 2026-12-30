#!/usr/bin/env node
/**
 * @file stage-npm-package.mjs
 * @description Assembles the public npm package `tech-lead-stack` (the MCP
 * server plus the skills and workflows it serves) in a staging folder, ready
 * for `npm pack`. The skills ship as one file, `.ai/skills.pack`, and no skill `.md`
 * (packages/core/src/lib/skills/skill-pack.ts): only the server decodes it.
 * The server finds its root by walking up from dist/ to a folder that holds
 * `.ai/skills.pack` and `.agents/workflows` (lib/skills/repo-root.ts).
 * Run `pnpm run mcp:build` first. Usage:
 *   node scripts/stage-npm-package.mjs [outDir]   (default: .tmp/npm-package)
 */

import { execFileSync } from 'child_process';
import fs from 'fs';
import { builtinModules } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';
import { isMain } from './lib/is-main.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CORE = path.join(ROOT, 'packages/core');
const BUNDLE = path.join(CORE, 'dist/mcp-server.mjs');
const EVAL_HARNESS = path.join(CORE, 'dist/eval-harness.mjs');

export const PUBLISHED_NAME = 'tech-lead-stack';

// Everything the server reads from its package root at runtime, except the
// skills: those are packed into .ai/skills.pack below.
const BUNDLED_PATHS = [
  '.ai/policies',
  '.ai/hooks',
  '.ai/control-ladder.json',
  '.ai/skills.graph.json',
  '.ai/agent-surfaces.json',
  '.agents/workflows',
  '.agents/pm-workflows',
  '.agents/hr-workflows',
  'LICENSE',
];

// The scripts that skills run, and every local file they import. They need
// Node only, so they run from the package with no install step. The CLI's
// `tool` command starts them (packages/core/src/cli/tool.ts).
export const SHIPPED_SCRIPTS = [
  'delivery-forecast.mjs',
  'forecast',
  'ai-impact-baseline.mjs',
  'slice-baseline.mjs',
  'check-story.mjs',
  'check-slice.mjs',
  'check-design-budgets.mjs',
  'slice',
  'lib/is-main.mjs',
  'lib/skill-text.mjs',
];

// Files outside scripts/ that a shipped script imports, kept at the same path
// so its import works from the package as it does from a clone.
export const SHIPPED_IMPORTS = ['packages/core/src/lib/tls-files.js'];

// TypeScript's code is inside dist/eval-harness.mjs, so its licence and notices
// ship with it, copied from the same installed package.
const TYPESCRIPT_NOTICES = ['LICENSE.txt', 'ThirdPartyNoticeText.txt'];
const NOTICES_DIR = 'third-party';

const packageName = (specifier) =>
  specifier
    .split('/')
    .slice(0, specifier.startsWith('@') ? 2 : 1)
    .join('/');

// npm's rule for a package name, optionally scoped. Text in the bundle that
// only looks like an import, such as the message `slash commands from
// "${prompts.name}"`, is not one.
const NPM_NAME = /^(?:@[a-z0-9][\w.~-]*\/)?[a-z0-9][\w.~-]*$/;

/** Package names the bundle imports, excluding Node built-ins and relative paths. */
export function bareImports(bundleSource) {
  const names = new Set();
  for (const [, specifier] of bundleSource.matchAll(
    // The lookbehind skips "from" and "import" written as strings, such as an
    // option named --from, whose closing quote would otherwise start a match.
    /(?<!["'\w$.])(?:from|import)\s*\(?\s*["']([^"'./][^"']*)["']/g
  )) {
    const name = packageName(specifier);
    if (
      NPM_NAME.test(name) &&
      !specifier.startsWith('node:') &&
      !builtinModules.includes(name)
    ) {
      names.add(name);
    }
  }
  return names;
}

/** The published package.json: public name, CLI entry, and only the runtime dependencies. */
export function buildManifest({ corePackage, runtimeDependencies }) {
  const dependencies = {};
  for (const name of [...runtimeDependencies].sort()) {
    const range = corePackage.dependencies?.[name];
    if (!range) {
      throw new Error(
        `The MCP bundle needs "${name}", but packages/core/package.json does not list it as a dependency.`
      );
    }
    dependencies[name] = range;
  }
  return {
    name: PUBLISHED_NAME,
    version: corePackage.version,
    description: corePackage.description,
    keywords: ['mcp', 'mcp-server', 'agent-skills', 'tech-lead', 'ai-agents'],
    license: corePackage.license,
    author: corePackage.author,
    homepage: corePackage.homepage,
    repository: corePackage.repository,
    bugs: corePackage.bugs,
    engines: corePackage.engines,
    type: 'module',
    bin: { [PUBLISHED_NAME]: 'dist/mcp-server.mjs' },
    files: ['dist', '.ai', '.agents', 'hooks', 'scripts', NOTICES_DIR].concat(
      SHIPPED_IMPORTS
    ),
    dependencies,
  };
}

function stage(outDir) {
  for (const file of [BUNDLE, EVAL_HARNESS]) {
    if (!fs.existsSync(file)) {
      throw new Error(`${file} is missing. Run: pnpm run mcp:build`);
    }
  }
  const corePackage = JSON.parse(
    fs.readFileSync(path.join(CORE, 'package.json'), 'utf8')
  );
  const runtimeDependencies = bareImports(fs.readFileSync(BUNDLE, 'utf8'));
  const manifest = buildManifest({ corePackage, runtimeDependencies });

  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(path.join(outDir, 'dist'), { recursive: true });
  fs.copyFileSync(BUNDLE, path.join(outDir, 'dist/mcp-server.mjs'));
  fs.copyFileSync(EVAL_HARNESS, path.join(outDir, 'dist/eval-harness.mjs'));
  const notices = path.join(outDir, NOTICES_DIR, 'typescript');
  fs.mkdirSync(notices, { recursive: true });
  for (const file of TYPESCRIPT_NOTICES) {
    fs.copyFileSync(
      path.join(CORE, 'node_modules/typescript', file),
      path.join(notices, file)
    );
  }
  for (const entry of BUNDLED_PATHS) {
    fs.cpSync(path.join(ROOT, entry), path.join(outDir, entry), {
      recursive: true,
    });
  }
  execFileSync(
    path.join(CORE, 'node_modules/.bin/tsx'),
    ['scripts/build-skill-pack.ts', ROOT, path.join(outDir, '.ai/skills.pack')],
    { cwd: CORE, stdio: ['ignore', 'ignore', 'inherit'] }
  );
  // The read guard: refresh copies it to ~/.tech-lead-stack/hooks.
  fs.cpSync(path.join(CORE, 'hooks'), path.join(outDir, 'hooks'), {
    recursive: true,
  });
  for (const entry of SHIPPED_SCRIPTS) {
    const to = path.join(outDir, 'scripts', entry);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.cpSync(path.join(ROOT, 'scripts', entry), to, { recursive: true });
  }
  for (const entry of SHIPPED_IMPORTS) {
    fs.mkdirSync(path.dirname(path.join(outDir, entry)), { recursive: true });
    fs.copyFileSync(path.join(ROOT, entry), path.join(outDir, entry));
  }
  fs.copyFileSync(path.join(CORE, 'README.md'), path.join(outDir, 'README.md'));
  fs.writeFileSync(
    path.join(outDir, 'package.json'),
    `${JSON.stringify(manifest, null, 2)}\n`
  );
  console.log(`Staged ${PUBLISHED_NAME}@${manifest.version} in ${outDir}`);
}

if (isMain(import.meta.url)) {
  try {
    stage(path.resolve(process.argv[2] ?? path.join(ROOT, '.tmp/npm-package')));
  } catch (err) {
    console.error(`stage-npm-package: ${err.message}`);
    process.exit(1);
  }
}
