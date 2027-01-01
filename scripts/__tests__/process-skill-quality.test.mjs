import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  ciSummary,
  improvementIssue,
  readReport,
  skillsNeedingImprovement,
} from '../process-skill-quality.mjs';

const report = {
  version: '1.5.0',
  skills: [{ name: 'good-skill' }, { name: 'needs-work' }],
  incomplete_scans: [],
  total_errors: 0,
  quality_config: { min_score: 0 },
  results: [
    {
      status: 'passed',
      skipped: false,
      incomplete_scans: [],
      quality: { overall_score: 82.5, grade: 'B' },
      quality_all: [
        {
          skill_name: 'good-skill',
          overall_score: 90,
          grade: 'A',
          dimensions: { correctness: { issues_count: 2 } },
        },
        {
          skill_name: 'needs-work',
          overall_score: 65,
          grade: 'D',
          dimensions: {
            correctness: { issues_count: 2 },
            reliability: { issues_count: 3 },
          },
        },
      ],
      findings: [
        {
          category: 'QUALITY',
          severity: 'medium',
          message: 'No examples provided',
          suggestion: 'Add an example using code blocks',
          metadata: { collection_skill: 'needs-work' },
        },
        {
          category: 'QUALITY',
          severity: 'low',
          message: 'No troubleshooting section documented',
          suggestion: 'Add a Troubleshooting section',
          // Collection reports can identify the skill only by artifact path.
          metadata: {
            artifact_path: '/tmp/skill-quality/skills/needs-work/SKILL.md',
          },
        },
      ],
    },
  ],
};

function readReportFromObject(value, minimumScore = 70) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'quality-report-'));
  const file = path.join(directory, 'report.json');
  fs.writeFileSync(file, JSON.stringify(value));
  try {
    return readReport(file, minimumScore);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

describe('skill quality reports', () => {
  it('reads collection and per-skill scores and their suggested fixes', () => {
    const summary = readReportFromObject(report);
    assert.deepEqual(summary, {
      version: '1.5.0',
      overallScore: 82.5,
      grade: 'B',
      minimumScore: 70,
      skills: [
        {
          name: 'good-skill',
          score: 90,
          grade: 'A',
          findings: 0,
          suggestions: [],
        },
        {
          name: 'needs-work',
          score: 65,
          grade: 'D',
          findings: 2,
          suggestions: [
            'Add an example using code blocks',
            'Add a Troubleshooting section',
          ],
        },
      ],
    });
  });

  it('creates one reusable issue for skills below the threshold', () => {
    const summary = readReportFromObject(report);
    const issue = improvementIssue(summary);
    assert.match(issue, /tech-lead-stack-skill-quality/);
    assert.match(issue, /Skills below 70\/100: \*\*1\*\*/);
    assert.match(issue, /needs-work/);
    assert.match(issue, /Add an example using code blocks/);
    assert.match(issue, /Add a Troubleshooting section/);
    assert.doesNotMatch(issue, /\| good-skill \|/);
    assert.match(ciSummary(summary), /does not block merging/);
    assert.match(ciSummary(summary), /will be created or updated/);
    assert.match(
      ciSummary(summary, false),
      /pull requests do not create issues/
    );
  });

  it('does not request an issue when every skill meets the threshold', () => {
    const summary = readReportFromObject(report, 60);
    assert.deepEqual(skillsNeedingImprovement(summary), []);
    assert.match(improvementIssue(summary), /No skill is below/);
    assert.match(ciSummary(summary), /No improvement issue is needed/);
  });

  it('rejects reports without quality scores or with incomplete scans', () => {
    assert.throws(
      () =>
        readReportFromObject({
          ...report,
          results: [{ quality: report.results[0].quality }],
        }),
      /exactly one quality result/
    );
    assert.throws(
      () =>
        readReportFromObject({
          ...report,
          incomplete_scans: [{ skill: 'needs-work' }],
        }),
      /incomplete scans/
    );
    assert.throws(
      () =>
        readReportFromObject({
          ...report,
          results: [
            {
              ...report.results[0],
              incomplete_scans: [{ skill: 'needs-work' }],
            },
          ],
        }),
      /Quality result contains incomplete scans/
    );
  });

  it('rejects a report made with a pass/fail threshold', () => {
    assert.throws(
      () =>
        readReportFromObject({
          ...report,
          quality_config: { min_score: 70 },
        }),
      /report-only mode/
    );
  });

  it('rejects evaluator errors instead of hiding them behind a score', () => {
    assert.throws(
      () => readReportFromObject({ ...report, total_errors: 1 }),
      /evaluator errors/
    );
  });
});
