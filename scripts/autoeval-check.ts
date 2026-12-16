import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { validatePlanContract } from '../packages/core/src/lib/ai/reflexion/plan-contract';

export function run() {
  console.log(
    JSON.stringify({ status: 'running', step: 'MinimumCD Verification' })
  );

  try {
    let testsPassed = true;
    try {
      execSync('npm test', { stdio: 'ignore' });
    } catch {
      testsPassed = false;
    }

    // Three dots: only what the branch changed since it left main, so a branch
    // behind main is not charged with main's newer files. --diff-filter=d drops
    // files the branch deleted, which cannot be read.
    const diff = execSync('git diff main...HEAD').toString();
    const diffFilesStr = execSync(
      'git diff --diff-filter=d --name-only main...HEAD'
    ).toString();
    const modifiedFiles = diffFilesStr
      .split('\n')
      .map((f) => f.trim())
      .filter((f) => f.length > 0 && f.endsWith('.md'));

    const results = {
      score: 100,
      violations: [] as string[],
      passed: true,
      testsPassed,
    };

    if (!testsPassed) {
      results.passed = false;
      results.violations.push('npm test failed');
    }

    // Only added lines: context and removed lines are not the branch's code.
    const addsConsoleLog = diff
      .split('\n')
      .some(
        (line) =>
          line.startsWith('+') &&
          !line.startsWith('+++') &&
          line.includes('console.log')
      );
    if (addsConsoleLog) {
      results.score -= 25;
      results.violations.push('Contains console.log');
    }

    for (const file of modifiedFiles) {
      if (file.includes('defect-library/plans/')) {
        continue;
      }

      const content = fs.readFileSync(
        path.resolve(process.cwd(), file),
        'utf-8'
      );
      if (content.includes('Phase 0') || content.includes('Atomic Task List')) {
        const report = validatePlanContract(content);
        if (!report.passesStructuralGate) {
          for (const violation of report.violations) {
            if (violation.severity === 'fatal') {
              results.score -= 50;
              results.violations.push(
                `[${file}] ${violation.locus}: ${violation.message}`
              );
            }
          }
        }
      }
    }

    if (results.score < 75) results.passed = false;

    console.log(JSON.stringify(results));

    process.exit(results.passed ? 0 : 1);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.log(JSON.stringify({ error: message, passed: false }));
    process.exit(1);
  }
}

if (require.main === module) {
  run();
}
