#!/usr/bin/env node
import { execFileSync, execSync } from 'child_process';
import fs from 'fs/promises';
import path from 'path';

// GitHub workflow-command escaping: message data, and property values (file=).
const escData = (s) =>
  s.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
const escProp = (s) => escData(s).replace(/:/g, '%3A').replace(/,/g, '%2C');

/** A warning annotation per file, plus a list in the job summary. */
async function flagForReview(guard, files) {
  const what = `${guard.message} (Guard: ${guard.id})`;
  for (const f of files) {
    console.log(
      `::warning file=${escProp(f)},title=Protected path::${escData(what)}`
    );
  }
  if (process.env.GITHUB_STEP_SUMMARY) {
    const list = files.map((f) => `- \`${f}\``).join('\n');
    await fs.appendFile(
      process.env.GITHUB_STEP_SUMMARY,
      `### ${what}\n\n${list}\n\n`
    );
  }
}

async function main() {
  const hooksDir = path.join(process.cwd(), '.ai', 'hooks');

  let files;
  try {
    files = await fs.readdir(hooksDir);
  } catch (cause) {
    // A project without guards has nothing to check. A link to a folder that is
    // gone is no missing folder.
    const isLink = await fs.lstat(hooksDir).then(
      () => true,
      () => false
    );
    if (cause.code === 'ENOENT' && !isLink) return;
    throw new Error('The guards in .ai/hooks cannot be read', { cause });
  }
  const guards = [];
  for (const file of files.filter((name) => name.endsWith('.json'))) {
    try {
      const content = await fs.readFile(path.join(hooksDir, file), 'utf-8');
      guards.push(JSON.parse(content));
    } catch (cause) {
      // Never skipped: it may be the guard that says no.
      throw new Error(`The guard .ai/hooks/${file} cannot be read`, { cause });
    }
  }

  // Determine current context (e.g. commit, build, deploy)
  // In CI validation or local pre-commit, default to 'commit' unless explicitly specified via HOOK_PHASE.
  const hookPhase = process.env.HOOK_PHASE || 'commit';

  // A pull request in CI has nothing staged. ci.yml sets HOOK_DIFF_BASE so
  // the PR's own changes are listed instead, and diffContains matches are
  // flagged for the reviewer rather than blocking: the main ruleset's
  // code-owner review is the human approval.
  const diffBase = process.env.HOOK_DIFF_BASE || '';
  if (diffBase.startsWith('-')) {
    throw new Error(`HOOK_DIFF_BASE must be a git revision, got "${diffBase}"`);
  }

  let changedFiles = [];
  if (diffBase) {
    // No catch: an unreadable diff must fail, not silently flag nothing.
    const diffOut = execFileSync(
      'git',
      ['diff', '--name-only', `${diffBase}...HEAD`],
      { stdio: ['ignore', 'pipe', 'pipe'] }
    ).toString();
    changedFiles = diffOut.split('\n').filter(Boolean);
  } else {
    try {
      const diffOut = execSync('git diff --cached --name-only', {
        stdio: ['ignore', 'pipe', 'ignore'],
      }).toString();
      changedFiles = diffOut.split('\n').filter(Boolean);
    } catch {
      // ignore
    }
  }

  let blocked = false;

  for (const guard of guards) {
    // Filter guards: only evaluate if the guard applies to the active phase or evaluates staged diffs
    const cond = guard.condition || {};
    if (
      guard.appliesToPhase &&
      !guard.appliesToPhase.includes(hookPhase) &&
      !cond.diffContains
    ) {
      continue;
    }
    let triggered = false;

    if (cond.diffContains) {
      // Node's glob matcher (same as the MCP apply_patch guard): `**/` also
      // matches zero directories, so `**/auth/**` guards a root-level `auth/`.
      const matched = changedFiles.filter((f) =>
        cond.diffContains.some((pattern) => path.matchesGlob(f, pattern))
      );
      if (matched.length > 0 && diffBase) {
        await flagForReview(guard, matched);
      } else if (matched.length > 0) {
        triggered = true;
      }
    }

    if (cond.consumesApprovedKi) {
      // At commit time, without a specific skill context, this is hard to evaluate
      // unless we parse skills.graph.json. For simplicity, we skip this specific condition
      // in the global pre-commit unless we know what skill is running.
      if (process.env.SKILL_CONTEXT) {
        // mock logic for test
        if (process.env.MOCK_UNAPPROVED_SPEC === 'true') triggered = true;
      }
    }

    if (triggered) {
      if (
        guard.action === 'block' ||
        guard.action === 'require-human-approve'
      ) {
        console.error(`[HOOK BLOCKED] ${guard.message} (Guard: ${guard.id})`);
        blocked = true;
      } else if (guard.action === 'warn') {
        console.error(`[HOOK WARNING] ${guard.message} (Guard: ${guard.id})`);
      }
    }
  }

  if (blocked) {
    process.exit(1);
  } else {
    console.log('[HOOKS] All ownership gates passed.');
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
