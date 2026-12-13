#!/usr/bin/env node
// Deterministic digest of a finished run for `retro`: no model, no network. JSON on stdout, `mode:` on stderr.
// retro-digest.mjs --kind loop-out|dev-team|plan --run <path> [--changed-from <ref>] [--model-class small|mid|large] [--category <c>] [--max-bytes <n>]
// exit 0 ok, 2 usage, 40 run unreadable (or git diff failed), 41 over the byte cap
import { readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { devTeam } from './retro/adapters/dev-team.mjs';
import { loopOut } from './retro/adapters/loop-out.mjs';
import { REF, plan } from './retro/adapters/plan.mjs';
import { resolveModelClass } from './retro/model-class.mjs';
import { applyRules } from './retro/rules.mjs';
import { capBytes } from './retro/cap.mjs';
import {
  CATEGORIES,
  TRANSCRIPT_ONLY,
  categoriesWithSignal,
  categoryView,
} from './retro/view.mjs';

const STACK_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..'
);
const ADAPTERS = { 'loop-out': loopOut, 'dev-team': devTeam, plan };
const OPTIONS = {
  kind: { type: 'string' },
  run: { type: 'string' },
  'model-class': { type: 'string' },
  'changed-from': { type: 'string' },
  category: { type: 'string' },
  'max-bytes': { type: 'string', default: '8000' },
};
const readOptional = (file) => readFile(file, 'utf8').catch(() => undefined);
const fail = (code, message) => (
  process.stderr.write(`retro-digest: ${message}\n`),
  code
);

async function main() {
  let args, cls;
  try {
    ({ values: args } = parseArgs({ options: OPTIONS, strict: true }));
    if (!ADAPTERS[args.kind])
      throw new Error(
        `--kind must be one of: ${Object.keys(ADAPTERS).join(', ')}`
      );
    if (!args.run) throw new Error('--run <path> is required');
    const ref = args['changed-from'];
    if (ref !== undefined && args.kind !== 'plan')
      throw new Error('--changed-from applies to --kind plan only');
    if (ref !== undefined && !REF.test(ref))
      throw new Error(
        '--changed-from must be a git ref (letters, digits, . _ / -; not starting with -)'
      );
    if (args.category && !CATEGORIES.includes(args.category))
      throw new Error(`--category must be one of: ${CATEGORIES.join(', ')}`);
    if (!/^[1-9]\d*$/.test(args['max-bytes']))
      throw new Error('--max-bytes must be a positive integer');
    cls = resolveModelClass({
      flag: args['model-class'],
      env: process.env.LOCAL_MODEL_CLASS,
      stackEnvText: await readOptional(path.join(STACK_ROOT, '.env')),
      homeEnvText: await readOptional(
        path.join(os.homedir(), '.tech-lead-stack', '.env')
      ),
    });
  } catch (error) {
    return fail(2, error.message);
  }
  const runPath = path.resolve(args.run);
  let fields;
  try {
    fields = await ADAPTERS[args.kind](runPath, {
      changedFrom: args['changed-from'],
    });
  } catch (error) {
    if (error.code === 'GIT_DIFF_FAILED') return fail(40, error.message);
    return fail(
      40,
      `run source missing or unreadable: ${runPath} (${error.code ?? error.message})`
    );
  }
  const mode = cls.modelClass === 'small' ? 'script-only' : 'full';
  process.stderr.write(`mode: ${mode}\n`);
  const digest = {
    schemaVersion: 1,
    mode,
    modelClass: cls.modelClass,
    modelClassSource: cls.source,
    runKind: args.kind,
    runPath: path.relative(process.cwd(), runPath) || '.',
    ...fields,
  };
  const rules = applyRules(digest);
  const transcript = TRANSCRIPT_ONLY.map((c) => ({
    field: c,
    reason: 'needs-transcript-adapter',
  }));
  Object.assign(digest, {
    candidates: rules.candidates,
    absent: [...(fields.absent ?? []), ...rules.absent, ...transcript],
  });
  const maxBytes = Number(args['max-bytes']);
  try {
    process.stdout.write(
      args.category
        ? capBytes({ value: categoryView(digest, args.category), maxBytes })
        : capBytes({
            value: digest,
            maxBytes,
            refresh: (d) => {
              d.categoriesWithSignal = categoriesWithSignal(d);
            },
          })
    );
  } catch (error) {
    return fail(41, error.message);
  }
  return 0;
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  process.exitCode = await main();
}
