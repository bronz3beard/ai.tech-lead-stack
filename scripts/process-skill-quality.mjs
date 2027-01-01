#!/usr/bin/env node
// Turn the evaluator's JSON report into a small CI summary and, when requested,
// one reusable improvement issue. Low quality never changes the CI exit code.
import fs from 'node:fs';
import path from 'node:path';
import { isMain } from './lib/is-main.mjs';

export const issueMarker = '<!-- tech-lead-stack-skill-quality -->';
const defaultReport = '.tmp/skill-quality/reports/skillevaluator-quality.json';
const evaluatorVersion = '1.5.0';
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
      suggestions: unique(skillFindings.map((finding) => finding.suggestion)),
    };
  });
  if (skills.length === 0) throw new Error('Report contains no skills');
  return {
    version: evaluatorVersion,
    overallScore: requiredNumber(
      quality.quality.overall_score,
      'collection score'
    ),
    grade: text(quality.quality.grade, '-'),
    minimumScore,
    skills,
  };
}

export function skillsNeedingImprovement(summary) {
  return summary.skills
    .filter((skill) => skill.score < summary.minimumScore)
    .sort((a, b) => a.score - b.score || a.name.localeCompare(b.name));
}

export function improvementIssue(summary) {
  const improved = skillsNeedingImprovement(summary);
  const lines = [
    issueMarker,
    '## Skill quality improvements',
    '',
    `The latest skill evaluation scored **${summary.overallScore}/100 (${summary.grade})** across ${summary.skills.length} skills.`,
    'This issue records improvement opportunities; it does not block a pull request.',
    '',
    `Skills below ${summary.minimumScore}/100: **${improved.length}**.`,
    '',
  ];
  if (improved.length === 0) {
    lines.push('No skill is below the current improvement threshold.');
  } else {
    lines.push(
      '| Skill | Score | Grade | Findings |',
      '| --- | ---: | :---: | ---: |',
      ...improved.map(
        (skill) =>
          `| \`${escapeCell(skill.name)}\` | ${skill.score} | ${skill.grade} | ${skill.findings} |`
      ),
      '',
      'The full findings and suggested fixes are attached to the workflow run.',
      '',
      '<details>',
      '<summary>Suggested improvements</summary>',
      ''
    );
    for (const skill of improved) {
      lines.push(`#### \`${skill.name}\` — ${skill.score}/100`, '');
      for (const suggestion of skill.suggestions) lines.push(`- ${suggestion}`);
      lines.push('');
    }
    lines.push('</details>', '');
  }
  lines.push(
    'The workflow updates this issue after later evaluations. Close it manually when the remaining improvements are accepted or no longer apply.'
  );
  return lines.join('\n');
}

export function ciSummary(summary, issueCreationAllowed = true) {
  const improved = skillsNeedingImprovement(summary);
  const outcome =
    improved.length === 0
      ? 'No improvement issue is needed.'
      : issueCreationAllowed
        ? 'An improvement issue will be created or updated.'
        : 'Improvement opportunities are listed in the reports; pull requests do not create issues.';
  return [
    '### Skill quality evaluation',
    '',
    `**${summary.overallScore}/100 (${summary.grade})** average across ${summary.skills.length} skills.`,
    `${improved.length} skill(s) below ${summary.minimumScore}/100.`,
    `${outcome} This quality result does not block merging.`,
    'Reports are attached to this workflow run.',
  ].join('\n');
}

function writeSummary(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${text}\n`);
}

export function needsImprovementIssue(summary) {
  return skillsNeedingImprovement(summary).length > 0;
}

function main() {
  const args = process.argv.slice(2);
  const report = args[0] || defaultReport;
  const summaryFile = args[1] || '.tmp/skill-quality/summary.md';
  const issueFile = args[2] || '';
  const minimumScore = Number(process.env.SKILL_QUALITY_MIN_SCORE || 70);
  if (!Number.isInteger(minimumScore) || minimumScore < 0 || minimumScore > 100)
    throw new Error('SKILL_QUALITY_MIN_SCORE must be between 0 and 100');
  const summary = readReport(report, minimumScore);
  const needsIssue = needsImprovementIssue(summary);
  const issueCreationAllowed =
    process.env.GITHUB_EVENT_NAME !== 'pull_request' &&
    process.env.GITHUB_REF === 'refs/heads/main';
  writeSummary(summaryFile, ciSummary(summary, issueCreationAllowed));
  if (issueFile) writeSummary(issueFile, improvementIssue(summary));
  if (process.env.GITHUB_OUTPUT) {
    fs.appendFileSync(process.env.GITHUB_OUTPUT, `needs_issue=${needsIssue}\n`);
  }
  console.log(
    `Skill quality: ${summary.overallScore}/100 (${summary.grade}); ${skillsNeedingImprovement(summary).length} skill(s) below ${minimumScore}.`
  );
}

if (isMain(import.meta.url)) main();
