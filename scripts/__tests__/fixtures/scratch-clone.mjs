import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const repoRoot = fs.realpathSync(
  fileURLToPath(new URL('../../..', import.meta.url))
);

/** A temporary folder, by its real path, deleted after test `t`. */
export function scratch(t, prefix) {
  const dir = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), `tls-${prefix}-`))
  );
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/**
 * A copy of what the installer and the cleaner use of this clone, for tests
 * that would change the clone they run in. `at`: its folder.
 */
export function copyClone(at) {
  for (const name of [
    'install.sh',
    'package.json',
    'scripts',
    'templates',
    '.ai',
    '.agents',
    '.github/pull_request_template.md',
    'packages/core/package.json',
    'packages/core/src/install',
  ])
    fs.cpSync(path.join(repoRoot, name), path.join(at, name), {
      recursive: true,
    });
  fs.symlinkSync(
    path.join(repoRoot, 'packages/core/node_modules'),
    path.join(at, 'packages/core/node_modules')
  );
  return at;
}

/**
 * Programs install.sh starts, replaced by ones that only write their name,
 * folder and arguments to a log; those in `failing` then exit 1. Returns
 * { PATH, calls() }.
 */
export function fakePrograms(t, names, failing = []) {
  const bin = scratch(t, 'bin');
  const log = path.join(bin, 'calls.log');
  fs.writeFileSync(log, '');
  for (const name of [...names, ...failing])
    fs.writeFileSync(
      path.join(bin, name),
      `#!/bin/bash\necho "${name} [$(pwd -P)] $*" >> "${log}"\nexit ${failing.includes(name) ? 1 : 0}\n`,
      { mode: 0o755 }
    );
  return {
    PATH: `${bin}${path.delimiter}${process.env.PATH}`,
    calls: () => fs.readFileSync(log, 'utf8').split('\n').filter(Boolean),
  };
}

/**
 * What `npm link` in `clone` makes: bin/<name> links into a global
 * node_modules, where the package is itself a link to the clone.
 */
export function npmLink({ clone, prefix, name, script }) {
  const modules = path.join(prefix, 'lib/node_modules');
  fs.mkdirSync(modules, { recursive: true });
  fs.mkdirSync(path.join(prefix, 'bin'), { recursive: true });
  const pkg = path.join(modules, 'tech-lead-stack-workspace');
  if (!fs.existsSync(pkg)) fs.symlinkSync(clone, pkg);
  const command = path.join(prefix, 'bin', name);
  fs.symlinkSync(
    `../lib/node_modules/tech-lead-stack-workspace/${script}`,
    command
  );
  return command;
}
