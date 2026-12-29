// Every `rtk.tools` command must point at files that exist once rtk-run.sh
// rewrites its stack-relative paths (the replace in scripts/rtk-run.sh). The
// same holds for the files that the package.json scripts run, and every tool
// that a skill tells an agent to run must be one of these commands.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { repoFiles, root } from '../lib/text-guard.mjs';

const pkg = JSON.parse(
  fs.readFileSync(path.join(root, 'package.json'), 'utf8')
);
const tools = pkg.rtk.tools;
const STACK_PATH = /(^|\s)(\.ai\/|\.agents\/|\.?scripts\/|templates\/)(\S*)/g;

test('rtk.tools commands name files that exist in the stack', () => {
  for (const [name, cmd] of Object.entries(tools)) {
    if (typeof cmd !== 'string') continue;
    for (const [, , dir, rest] of cmd.matchAll(STACK_PATH))
      assert.ok(
        fs.existsSync(path.join(root, dir + rest)),
        `${name}: ${dir + rest} does not exist`
      );
  }
});

// A skill is loaded with get_skills (the server records it), so a tool names
// the skill and never prints its file.
test('no rtk tool prints a skill file', () => {
  for (const [name, cmd] of Object.entries(tools))
    assert.ok(
      typeof cmd !== 'string' || !/\.ai\/(pm-|hr-)?skills\//.test(cmd),
      `rtk tool "${name}" prints a skill file: ${cmd}`
    );
});

// The texts an agent or a reader follows; the dated designs stay as they were. `rtk run <tool>` works only with the shell alias
// that install.sh adds, which an agent's shell does not load, and the real
// `rtk` has a `run` of its own: the tool runner is always `./.ai/rtk-run`.
const AGENT_TEXTS = [
  '.ai/agents.md',
  '.ai/skills',
  '.ai/pm-skills',
  '.ai/hr-skills',
  '.ai/policies',
  '.ai/maintainer',
  '.agents',
  'templates',
  'defect-library/README.md',
  'docs',
  ':!docs/designs',
  'README.md',
  'ONBOARDING.md',
];

// One line per tool in `text` that is no command, and per `rtk run`.
function toolProblems(file, text) {
  const flat = text.replace(/\s*\n[>\s]*/g, ' '); // a command may be wrapped
  return [
    ...[...flat.matchAll(/rtk-run run ([a-z][\w-]*)/g)]
      .filter(([, tool]) => typeof tools[tool] !== 'string')
      .map(([, tool]) => `${file} runs ${tool}, no command in rtk.tools`),
    ...[...flat.matchAll(/(?<![\w./-])rtk (?:run|list)\b/g)].map(
      ([old]) => `${file} says "${old}"; write ./.ai/rtk-run`
    ),
  ];
}

test('an unknown tool, a skill run as a tool and the alias are found', () => {
  assert.deepEqual(
    toolProblems(
      'x.md',
      '`./.ai/rtk-run run\n> nope`, `./.ai/rtk-run run security-audit`, `rtk run eval`'
    ),
    [
      'x.md runs nope, no command in rtk.tools',
      'x.md runs security-audit, no command in rtk.tools',
      'x.md says "rtk run"; write ./.ai/rtk-run',
    ]
  );
  const fine =
    '`./.ai/rtk-run run <tool>`, `./.ai/rtk-run list`, `./.ai/rtk-run run eval`, `rtk npm test`';
  assert.deepEqual(toolProblems('x.md', fine), []);
});

test('skills, launchers, policies, templates and docs run tools that exist', () => {
  const problems = repoFiles(AGENT_TEXTS).flatMap((file) =>
    toolProblems(file, fs.readFileSync(path.join(root, file), 'utf8'))
  );
  assert.equal(problems.length, 0, `\n${problems.join('\n')}`);
});

// A file in a script command: an optional `./`, any folders, then a folder
// that holds files a script runs.
const SCRIPT_PATH =
  /(?:^|\s)(?:\.\/)?((?:[\w.@-]+\/)*(?:scripts|\.ai|\.agents|templates)\/\S+)/g;

// One line per file that a script in `pkgDir`'s package.json runs and that
// is missing. A path is read from that package's own folder.
function missingScriptFiles(pkgDir, scripts) {
  const problems = [];
  for (const [name, cmd] of Object.entries(scripts))
    for (const [, file] of cmd.matchAll(SCRIPT_PATH)) {
      if (file.includes('*')) continue; // a glob, which the shell expands
      if (!fs.existsSync(path.join(root, pkgDir, file)))
        problems.push(
          `${path.join(pkgDir, 'package.json')} script "${name}" runs ${file}, which does not exist`
        );
    }
  return problems;
}

test('a missing script file is found in either package, with ./ or outside scripts/', () => {
  assert.deepEqual(
    missingScriptFiles('', {
      a: 'bash ./scripts/nope.sh',
      b: 'tsx packages/core/scripts/nope.ts',
    }),
    [
      'package.json script "a" runs scripts/nope.sh, which does not exist',
      'package.json script "b" runs packages/core/scripts/nope.ts, which does not exist',
    ]
  );
  const core = { c: 'tsx scripts/nope.ts', ok: 'node scripts/build-index.ts' };
  assert.deepEqual(missingScriptFiles('packages/core', core), [
    'packages/core/package.json script "c" runs scripts/nope.ts, which does not exist',
  ]);
});

test('package.json scripts run files that exist', () => {
  const problems = ['', 'packages/core'].flatMap((pkgDir) =>
    missingScriptFiles(
      pkgDir,
      JSON.parse(
        fs.readFileSync(path.join(root, pkgDir, 'package.json'), 'utf8')
      ).scripts
    )
  );
  assert.equal(problems.length, 0, `\n${problems.join('\n')}`);
});
