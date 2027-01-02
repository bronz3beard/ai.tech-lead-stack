#!/usr/bin/env node
// Turn the evaluator's JSON report into a small CI summary, a tracked badge
// JSON snapshot and, when requested, one reusable improvement issue.
//
// Low quality never changes the CI exit code. Evaluator errors, incomplete
// scans and unusable reports do.
//
// Collection Average: the arithmetic mean of the per-skill overall_score
// values across every evaluated skill, written as an explicit percentage
// (score/100) together with the skill count. The evaluator's own separate
// quality.overall_score field is NOT used for the badge or called an average;
// this script computes the mean itself so the definition is explicit and
// testable.
import fs from 'node:fs';
import path from 'node:path';
import { isMain } from './lib/is-main.mjs';

export const issueMarker = '<!-- tech-lead-stack-skill-quality -->';
export const badgeLabel = 'skill quality collection average';
export const defaultReport =
  '.tmp/skill-quality/reports/skillevaluator-quality.json';
export const evaluatorVersion = '1.5.0';
const reportOnlyThreshold = 0;

function number(value, fallback = 0) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function requiredNumber(value, label) {
  if (typeof value !== 'number' || !Number.isFinite(value))
    throw new Error(`Report has no valid ${label}`);
  return value;
}

function text(value, fallback = '') {
  return typeof value === 'string' && value.trim() ? value : fallback;
}

function unique(items) {
  return [...new Set(items)];
}

function escapeCell(value) {
  return String(value).replaceAll('|', '\\|').replaceAll('\n', ' ');
}

// Round to one decimal place, the same precision the evaluator uses for
// per-skill scores, so the displayed average matches hand calculation.
export function round1(value) {
  return Math.round(value * 10) / 10;
}

// The Collection Average: arithmetic mean of per-skill overall_score values.
export function collectionAverage(skills) {
  if (!Array.isArray(skills) || skills.length === 0)
    throw new Error('Cannot compute a collection average with no skills');
  const total = skills.reduce((sum, skill) => sum + skill.score, 0);
  return round1(total / skills.length);
}

// Human-readable percentage with the skill count, e.g. "79.0% (67 skills)".
export function averageLabel(average, count) {
  return `${average.toFixed(1)}% (${count} skill${count === 1 ? '' : 's'})`;
}

// Shields endpoint JSON for the tracked .github/badges/skill-quality.json.
// Color bands follow the improvement threshold so the badge stays advisory.
export function badgeJson(summary) {
  const average = collectionAverage(summary.skills);
  const below = summary.skills.filter(
    (skill) => skill.score < summary.minimumScore
  ).length;
  let color = 'green';
  if (below > 0) color = average >= summary.minimumScore ? 'yellow' : 'orange';
  return {
    schemaVersion: 1,
    label: badgeLabel,
    message: averageLabel(average, summary.skills.length),
    color,
    cacheSeconds: 3600,
  };
}

export function readReport(file, minimumScore = 70) {
  const report = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (text(report.version) !== evaluatorVersion)
    throw new Error(
      `Report was not made by SkillEvaluator ${evaluatorVersion}`
    );
  if (!Array.isArray(report.results)) throw new Error('Report has no results');
  if (!Array.isArray(report.incomplete_scans))
    throw new Error('Report has no scan-completeness result');
  if (report.incomplete_scans.length > 0)
    throw new Error('Report contains incomplete scans');
  if (requiredNumber(report.total_errors, 'evaluator error count') !== 0)
    throw new Error('Report contains evaluator errors');
  const qualityResults = report.results.filter((result) => result.quality_all);
  if (qualityResults.length !== 1)
    throw new Error('Report must contain exactly one quality result');
  const quality = qualityResults[0];
  if (!quality.quality || !Array.isArray(quality.quality_all))
    throw new Error('Report has no per-skill quality scores');
  if (quality.skip_reason || quality.status === 'skipped' || quality.skipped)
    throw new Error(`Quality evaluation was skipped: ${quality.skip_reason}`);
  if (!Array.isArray(quality.incomplete_scans))
    throw new Error('Quality result has no scan-completeness result');
  if (quality.incomplete_scans.length > 0)
    throw new Error('Quality result contains incomplete scans');
  if (number(report.quality_config?.min_score, -1) !== reportOnlyThreshold)
    throw new Error('Report was not generated in report-only mode');
  if (report.skills?.length !== quality.quality_all.length)
    throw new Error('Report skill count does not match its quality scores');

  const knownSkills = new Set(
    quality.quality_all.map((skill) => text(skill.skill_name, 'unknown'))
  );
  const findings = new Map();
  for (const finding of quality.findings || []) {
    if (finding.category !== 'QUALITY') continue;
    const artifactSkill = Object.values(finding.metadata || {})
      .filter((value) => typeof value === 'string')
      .map((value) => value.split(/[\\/]/).at(-2))
      .find((value) => knownSkills.has(value));
    const name = text(
      finding.metadata?.collection_skill,
      text(finding.metadata?.member_label, artifactSkill || 'unknown')
    );
    if (!findings.has(name)) findings.set(name, []);
    findings.get(name).push({
      severity: text(finding.severity, 'info'),
      check: text(finding.check_name, 'quality'),
      message: text(finding.message, 'Quality improvement suggested'),
      suggestion: text(
        finding.suggestion,
        'Review this skill and improve the suggested area'
      ),
    });
  }

  const skills = quality.quality_all.map((skill) => {
    const name = text(skill.skill_name, 'unknown');
    if (!name || name === 'unknown')
      throw new Error('Report has an unnamed skill');
    const skillFindings = findings.get(name) || [];
    return {
      name,
      score: requiredNumber(skill.overall_score, `score for ${name}`),
      grade: text(skill.grade, '-'),
      findings: skillFindings.length,
      mediumFindings: skillFindings.filter(
        (finding) => finding.severity === 'medium'
      ),
      lowFindings: skillFindings.filter((finding) => finding.severity === 'low')
        .length,
      suggestions: unique(skillFindings.map((finding) => finding.suggestion)),
    };
  });
  if (skills.length === 0) throw new Error('Report contains no skills');
  return {
    version: evaluatorVersion,
    // The Collection Average is computed from the per-skill scores, never
    // copied from the report's separate quality.overall_score field.
    collectionAverage: collectionAverage(skills),
    minimumScore,
    skills,
  };
}

export function skillsNeedingImprovement(summary) {
  return summary.skills
    .filter((skill) => skill.score < summary.minimumScore)
    .sort((a, b) => a.score - b.score || a.name.localeCompare(b.name));
}

// Medium-severity findings across all skills, for the improvement issue.
export function mediumFindings(summary) {
  const rows = [];
  for (const skill of summary.skills) {
    for (const finding of skill.mediumFindings) {
      rows.push({ skill: skill.name, ...finding });
    }
  }
  return rows.sort(
    (a, b) => a.skill.localeCompare(b.skill) || a.check.localeCompare(b.check)
  );
}

// Grouped low-severity counts per skill, for the improvement issue.
export function lowFindingCounts(summary) {
  return summary.skills
    .filter((skill) => skill.lowFindings > 0)
    .map((skill) => ({ name: skill.name, count: skill.lowFindings }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

// True when there is anything actionable for the improvement issue: either
// medium findings or at least one skill below the configurable threshold.
export function needsImprovementIssue(summary) {
  return (
    mediumFindings(summary).length > 0 ||
    skillsNeedingImprovement(summary).length > 0
  );
}

export function improvementIssue(summary) {
  const average = summary.collectionAverage;
  const below = skillsNeedingImprovement(summary);
  const medium = mediumFindings(summary);
  const lowCounts = lowFindingCounts(summary);
  const lines = [
    issueMarker,
    '## Skill quality improvements',
    '',
    `The latest skill evaluation reached a **Collection Average of ${average.toFixed(1)}%**`,
    `(arithmetic mean of per-skill overall_score values) across ${summary.skills.length} skills.`,
    'This issue records improvement opportunities; it does not block a pull request.',
    '',
  ];
  if (medium.length === 0 && below.length === 0) {
    lines.push(
      'No actionable findings: no medium findings and no skill below the current improvement threshold.'
    );
  } else {
    if (below.length > 0) {
      lines.push(
        `Skills below ${summary.minimumScore}/100: **${below.length}**.`,
        ''
      );
      lines.push(
        '| Skill | Score | Grade | Medium | Low |',
        '| --- | ---: | :---: | ---: | ---: |',
        ...below.map(
          (skill) =>
            `| \`${escapeCell(skill.name)}\` | ${skill.score} | ${skill.grade} | ${skill.mediumFindings.length} | ${skill.lowFindings} |`
        ),
        ''
      );
    }
    if (medium.length > 0) {
      lines.push(`Medium findings: **${medium.length}**.`, '');
      lines.push(
        '| Skill | Check | Message | Suggestion |',
        '| --- | --- | --- | --- |',
        ...medium.map(
          (finding) =>
            `| \`${escapeCell(finding.skill)}\` | ${escapeCell(finding.check)} | ${escapeCell(finding.message)} | ${escapeCell(finding.suggestion)} |`
        ),
        ''
      );
    }
    if (lowCounts.length > 0) {
      lines.push('Low findings by skill (grouped counts):', '');
      for (const entry of lowCounts) {
        lines.push(`- \`${entry.name}\`: ${entry.count} low finding(s)`);
      }
      lines.push('');
    }
  }
  lines.push(
    'The workflow updates this issue after later evaluations. Close it manually when the remaining improvements are accepted or no longer apply.'
  );
  return lines.join('\n');
}

export function ciSummary(summary, issueCreationAllowed = true) {
  const average = summary.collectionAverage;
  const below = skillsNeedingImprovement(summary);
  const medium = mediumFindings(summary);
  const actionable = medium.length > 0 || below.length > 0;
  const outcome = !actionable
    ? 'No improvement issue is needed.'
    : issueCreationAllowed
      ? 'An improvement issue will be created or updated.'
      : 'Improvement opportunities are listed in the reports; pull requests do not create issues.';
  return [
    '### Skill quality evaluation',
    '',
    `**Collection Average: ${average.toFixed(1)}%** (arithmetic mean of per-skill overall_score values) across ${summary.skills.length} skills.`,
    `${below.length} skill(s) below ${summary.minimumScore}/100; ${medium.length} medium finding(s).`,
    `${outcome} This quality result does not block merging.`,
    'Reports are attached to this workflow run.',
  ].join('\n');
}

function writeSummary(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${text}\n`);
}

// True only for a trusted main push or manual dispatch: the only situations
// where this script may signal that a badge JSON should be published.
export function isTrustedMainRun(eventName, ref) {
  return (
    eventName !== 'pull_request' &&
    eventName !== 'pull_request_target' &&
    ref === 'refs/heads/main'
  );
}

function main() {
  const args = process.argv.slice(2);
  const report = args[0] || defaultReport;
  const summaryFile = args[1] || '.tmp/skill-quality/summary.md';
  const issueFile = args[2] || '';
  const badgeFile = args[3] || '';
  const minimumScore = Number(process.env.SKILL_QUALITY_MIN_SCORE || 70);
  if (!Number.isInteger(minimumScore) || minimumScore < 0 || minimumScore > 100)
    throw new Error('SKILL_QUALITY_MIN_SCORE must be between 0 and 100');
  const summary = readReport(report, minimumScore);
  const needsIssue = needsImprovementIssue(summary);
  const trustedMain = isTrustedMainRun(
    process.env.GITHUB_EVENT_NAME,
    process.env.GITHUB_REF
  );
  writeSummary(summaryFile, ciSummary(summary, trustedMain));
  if (issueFile) writeSummary(issueFile, improvementIssue(summary));
  // The badge JSON is written everywhere for inspection, but only a trusted
  // main run may publish it (the workflow's publish job commits it).
  if (badgeFile)
    writeSummary(badgeFile, `${JSON.stringify(badgeJson(summary), null, 2)}\n`);
  if (process.env.GITHUB_OUTPUT) {
    fs.appendFileSync(
      process.env.GITHUB_OUTPUT,
      `needs_issue=${needsIssue}\ntrusted_main=${trustedMain}\n`
    );
  }
  console.log(
    `Skill quality Collection Average: ${summary.collectionAverage.toFixed(1)}% across ${summary.skills.length} skills; ${skillsNeedingImprovement(summary).length} skill(s) below ${minimumScore}.`
  );
}

if (isMain(import.meta.url)) main();
