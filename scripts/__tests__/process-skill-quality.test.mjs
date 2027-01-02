import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  badgeJson,
  ciSummary,
  collectionAverage,
  improvementIssue,
  isTrustedMainRun,
  mediumFindings,
  lowFindingCounts,
  needsImprovementIssue,
  readReport,
  skillsNeedingImprovement,
} from '../process-skill-quality.mjs';

// Mirrors the real SkillEvaluator 1.5.0 JSON report shape, verified against a
// live run of `skillevaluator quality-check --min-score 0`.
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
          check_name: 'quality_correctness',
          message: 'No examples provided',
          suggestion: 'Add an example using code blocks',
          metadata: { collection_skill: 'needs-work' },
        },
        {
          category: 'QUALITY',
          severity: 'low',
          check_name: 'quality_reliability',
          message: 'No troubleshooting section documented',
          suggestion: 'Add a Troubleshooting section',
          // Collection reports can identify the skill only by artifact path.
          metadata: {
            artifact_path: '/tmp/skill-quality/skills/needs-work/SKILL.md',
          },
        },
        {
          category: 'QUALITY',
          severity: 'low',
          check_name: 'quality_discoverability',
          message: 'Description lacks trigger context',
          suggestion: 'Add trigger context to the description',
          metadata: { collection_skill: 'good-skill' },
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

describe('collection average', () => {
  it('is the arithmetic mean of per-skill overall_score values', () => {
    const summary = readReportFromObject(report);
    // (90 + 65) / 2 = 77.5
    assert.equal(summary.collectionAverage, 77.5);
    assert.equal(collectionAverage(summary.skills), 77.5);
  });

  it('rounds to one decimal place like the evaluator per-skill scores', () => {
    const summary = readReportFromObject({
      ...report,
      results: [
        {
          ...report.results[0],
          quality_all: [
            { skill_name: 'a', overall_score: 81.2, grade: 'B' },
            { skill_name: 'b', overall_score: 70.8, grade: 'C' },
            { skill_name: 'c', overall_score: 85, grade: 'B' },
          ],
        },
      ],
      skills: [{ name: 'a' }, { name: 'b' }, { name: 'c' }],
      findings: undefined,
    });
    // (81.2 + 70.8 + 85) / 3 = 79.0
    assert.equal(summary.collectionAverage, 79);
  });

  it('throws when there are no skills to average', () => {
    assert.throws(() => collectionAverage([]), /no skills/);
  });

  it('never uses the report separate quality.overall_score for the average', () => {
    const summary = readReportFromObject({
      ...report,
      // A misleading collection field that differs from the per-skill mean.
      results: [
        {
          ...report.results[0],
          quality: { overall_score: 12.3, grade: 'F' },
        },
      ],
    });
    assert.equal(summary.collectionAverage, 77.5);
  });
});

describe('skill quality reports', () => {
  it('reads per-skill scores and their suggested fixes', () => {
    const summary = readReportFromObject(report);
    assert.equal(summary.version, '1.5.0');
    assert.equal(summary.minimumScore, 70);
    assert.deepEqual(
      summary.skills.map((skill) => ({
        name: skill.name,
        score: skill.score,
        grade: skill.grade,
        findings: skill.findings,
      })),
      [
        { name: 'good-skill', score: 90, grade: 'A', findings: 1 },
        { name: 'needs-work', score: 65, grade: 'D', findings: 2 },
      ]
    );
    const needsWork = summary.skills.find((skill) => skill.name === 'needs-work');
    assert.deepEqual(needsWork.suggestions, [
      'Add an example using code blocks',
      'Add a Troubleshooting section',
    ]);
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

  it('rejects a report from a different evaluator version', () => {
    assert.throws(
      () => readReportFromObject({ ...report, version: '9.9.9' }),
      /SkillEvaluator 1.5.0/
    );
  });
});

describe('improvement issue triage', () => {
  it('includes medium findings with skill, check, message and suggestion', () => {
    const summary = readReportFromObject(report);
    const medium = mediumFindings(summary);
    assert.equal(medium.length, 1);
    assert.equal(medium[0].skill, 'needs-work');
    assert.equal(medium[0].check, 'quality_correctness');
    assert.equal(medium[0].message, 'No examples provided');
    assert.equal(medium[0].suggestion, 'Add an example using code blocks');
  });

  it('groups low finding counts per skill', () => {
    const summary = readReportFromObject(report);
    const lowCounts = lowFindingCounts(summary);
    assert.deepEqual(lowCounts, [
      { name: 'good-skill', count: 1 },
      { name: 'needs-work', count: 1 },
    ]);
  });

  it('requests an issue when there are medium findings even above threshold', () => {
    // Both skills score above 60, but a medium finding exists.
    const summary = readReportFromObject(report, 60);
    assert.deepEqual(skillsNeedingImprovement(summary), []);
    assert.equal(needsImprovementIssue(summary), true);
  });

  it('requests an issue when a skill is below the threshold', () => {
    const summary = readReportFromObject(report, 70);
    assert.equal(needsImprovementIssue(summary), true);
    assert.deepEqual(
      skillsNeedingImprovement(summary).map((skill) => skill.name),
      ['needs-work']
    );
  });

  it('does not request an issue when there are no actionable findings', () => {
    const clean = {
      ...report,
      results: [
        {
          ...report.results[0],
          findings: [],
          quality_all: [
            { skill_name: 'good-skill', overall_score: 90, grade: 'A' },
            { skill_name: 'also-good', overall_score: 85, grade: 'A' },
          ],
        },
      ],
      skills: [{ name: 'good-skill' }, { name: 'also-good' }],
    };
    const summary = readReportFromObject(clean, 70);
    assert.equal(needsImprovementIssue(summary), false);
    assert.match(improvementIssue(summary), /No actionable findings/);
    assert.match(ciSummary(summary), /No improvement issue is needed/);
  });

  it('writes the issue body with medium table and grouped low counts', () => {
    const summary = readReportFromObject(report);
    const issue = improvementIssue(summary);
    assert.match(issue, /tech-lead-stack-skill-quality/);
    assert.match(issue, /Collection Average of 77.5%/);
    assert.match(issue, /across 2 skills/);
    assert.match(issue, /Skills below 70\/100: \*\*1\*\*/);
    assert.match(issue, /\| Skill \| Check \| Message \| Suggestion \|/);
    assert.match(issue, /quality_correctness/);
    assert.match(issue, /No examples provided/);
    assert.match(issue, /Add an example using code blocks/);
    assert.match(issue, /Low findings by skill/);
    assert.match(issue, /`needs-work`: 1 low finding/);
    assert.match(issue, /`good-skill`: 1 low finding/);
    // Raw evaluator boilerplate never appears.
    assert.doesNotMatch(issue, /403|Forbidden|API key|total_errors/);
  });

  it('keeps the CI summary advisory and PR-aware', () => {
    const summary = readReportFromObject(report);
    assert.match(ciSummary(summary), /Collection Average: 77.5%/);
    assert.match(ciSummary(summary), /does not block merging/);
    assert.match(ciSummary(summary), /will be created or updated/);
    assert.match(
      ciSummary(summary, false),
      /pull requests do not create issues/
    );
  });
});

describe('badge JSON', () => {
  it('shows the Collection Average as a percentage with the skill count', () => {
    const summary = readReportFromObject(report);
    const badge = badgeJson(summary);
    assert.equal(badge.schemaVersion, 1);
    assert.equal(badge.label, 'skill quality collection average');
    assert.equal(badge.message, '77.5% (2 skills)');
    assert.equal(badge.cacheSeconds, 3600);
  });

  it('uses a singular skill label for one skill', () => {
    const summary = readReportFromObject({
      ...report,
      results: [
        {
          ...report.results[0],
          quality_all: [
            { skill_name: 'only', overall_score: 88, grade: 'A' },
          ],
          findings: [],
        },
      ],
      skills: [{ name: 'only' }],
    });
    assert.equal(badgeJson(summary).message, '88.0% (1 skill)');
  });

  it('turns yellow or orange when skills fall below the threshold', () => {
    const summary = readReportFromObject(report, 70);
    // Average 77.5 is above 70 but one skill (65) is below: yellow.
    assert.equal(badgeJson(summary).color, 'yellow');
    const lowSummary = readReportFromObject(report, 80);
    // Average 77.5 is below 80: orange.
    assert.equal(badgeJson(lowSummary).color, 'orange');
  });

  it('is green when every skill meets the threshold', () => {
    const summary = readReportFromObject(report, 60);
    assert.equal(badgeJson(summary).color, 'green');
  });
});

describe('trusted main run detection (no PR write)', () => {
  it('allows only non-PR events on refs/heads/main', () => {
    assert.equal(isTrustedMainRun('push', 'refs/heads/main'), true);
    assert.equal(isTrustedMainRun('workflow_dispatch', 'refs/heads/main'), true);
  });

  it('denies pull requests even on the main ref', () => {
    assert.equal(isTrustedMainRun('pull_request', 'refs/heads/main'), false);
    assert.equal(isTrustedMainRun('pull_request_target', 'refs/heads/main'), false);
  });

  it('denies non-main refs for non-PR events', () => {
    assert.equal(isTrustedMainRun('push', 'refs/heads/feature-x'), false);
    assert.equal(isTrustedMainRun('workflow_dispatch', 'refs/heads/feature-x'), false);
  });
});
