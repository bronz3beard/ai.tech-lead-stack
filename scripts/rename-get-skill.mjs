#!/usr/bin/env node
// SC-9a: skill text and docs name the `get_skills` tool, never `get_skill`.
//
//   node scripts/rename-get-skill.mjs           # rewrite the files, print each one changed
//   node scripts/rename-get-skill.mjs --check   # list what is left, exit 1 if anything is
//
// Safe to run again after another branch edits the same files. It skips what
// must wait for SC-9b, while the server still registers `get_skill`: the
// ALLOWED tool list in docs/agent-setup.md, the server code and the tests.
//
// Scope, for the rename and for --check alike: every .md file under .ai and
// .agents, plus the files in FILES. Nothing else is read, so a `get_skill`
// elsewhere (code, tests, CHANGELOG, design records, apps/dashboard) is not
// found by --check.
import fs from 'node:fs';
import path from 'node:path';
import { isMain } from './lib/is-main.mjs';
import { repoFiles, root } from './lib/text-guard.mjs';

const FILES = [
  'AGENTS.md',
  'CLAUDE.md',
  'README.md',
  'ONBOARDING.md',
  'docs/agent-setup.md',
  'docs/architecture.md',
  'docs/editors/cline.md',
  'docs/editors/gemini.md',
  'docs/install-and-uninstall.md',
  'docs/local-model-fit.md',
  'docs/methodology.md',
  'docs/skill-readiness.md',
  'docs/web-app.md',
  'install.sh',
  'scripts/rtk-run.sh',
  'packages/core/src/lib/telemetry-service.ts',
  'packages/core/scripts/generate-skill-registry.ts',
];
// Every skill, launcher and agent guide (generated JSON is rebuilt instead).
const FOLDERS = ['.ai', '.agents'];

// The ALLOWED list must name exactly the registered tools (check-agent-setup).
const KEEP_LINE = /^Toolbox tools:/;
const LEFT = /get_skill(?![s\w])/;

// Pairs first, so "`get_skills` or `get_skill`" becomes one name, not two.
const RULES = [
  [/`get_skill`\/`get_skills` return /g, '`get_skills` returns '],
  [/`get_skills` or `get_skill`/g, '`get_skills`'],
  [/`get_skill` and `get_skills`/g, '`get_skills`'],
  [/`get_skills`\/`get_skill`/g, '`get_skills`'],
  [/`get_skill`\/`get_skills`/g, '`get_skills`'],
  [/get_skill\(s\)/g, 'get_skills'],
  [/get_skill(?![s\w])/g, 'get_skills'],
];

/** `text` with every `get_skill` renamed, except on the ALLOWED tool line. */
export function renameGetSkill(text) {
  return text
    .split('\n')
    .map((line) =>
      KEEP_LINE.test(line)
        ? line
        : RULES.reduce((out, [from, to]) => out.replace(from, to), line)
    )
    .join('\n');
}

function targets() {
  const inFolders = repoFiles(FOLDERS).filter((file) => file.endsWith('.md'));
  return [...FILES, ...inFolders];
}

function check() {
  const left = [];
  for (const file of targets()) {
    const lines = fs.readFileSync(path.join(root, file), 'utf8').split('\n');
    lines.forEach((line, i) => {
      if (LEFT.test(line) && !KEEP_LINE.test(line))
        left.push(`${file}:${i + 1}: ${line.trim()}`);
    });
  }
  if (left.length === 0) return 0;
  console.log(`get_skill is still named in:\n${left.join('\n')}`);
  return 1;
}

function rename() {
  for (const file of targets()) {
    const full = path.join(root, file);
    const text = fs.readFileSync(full, 'utf8');
    const renamed = renameGetSkill(text);
    if (renamed === text) continue;
    fs.writeFileSync(full, renamed);
    console.log(file);
  }
  return 0;
}

if (isMain(import.meta.url))
  process.exit(process.argv.includes('--check') ? check() : rename());
