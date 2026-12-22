const { z } = require('zod');

// We use the AnswersSchema definition structure from src/lib/ai/reflexion/schema.ts
const AnswersSchema = z.object({
  runId: z.string(),
  decisions: z
    .array(z.object({ id: z.string(), answer: z.string() }))
    .default([]),
  directive: z.enum(['approve', 'stop']).optional(),
});

function extractRunIdMarker(body) {
  if (!body) return null;
  const match = body.match(/<!--\s*reflexion-run:(\d+)\s*-->/);
  return match ? match[1] : null;
}

function extractProcessedCommentIdMarker(body) {
  if (!body) return null;
  const match = body.match(/<!--\s*processed-comment-id:(\d+)\s*-->/);
  return match ? match[1] : null;
}

function formatRunnerComment(opts) {
  const parts = [];

  parts.push(`<!-- reflexion-run:${opts.runId} -->`);
  if (opts.triggeringCommentId) {
    parts.push(`<!-- processed-comment-id:${opts.triggeringCommentId} -->`);
  }

  if (opts.diagnostic) {
    parts.push('### 🚨 Reflexion Loop Error');
    parts.push(opts.diagnostic);
    return parts.join('\n\n');
  }

  const isApprove = !!opts.idePrompt;

  if (isApprove) {
    parts.push('### ✅ Reflexion Loop Approved');
    parts.push('The plan has been approved. The finalized prompt is below:');
  } else {
    parts.push('### 🤖 Reflexion Loop Status');

    if (opts.scoreTable) {
      parts.push(opts.scoreTable);
    }

    if (opts.adjudicatorVerdict) {
      parts.push(`**Verdict:** ${opts.adjudicatorVerdict}`);
    }

    if (opts.usageCost) {
      parts.push(`*${opts.usageCost}*`);
    }
  }

  if (opts.plan) {
    parts.push('__PLAN_PLACEHOLDER__');
  }

  if (isApprove) {
    parts.push('<details><summary><b>ide-prompt.md</b></summary>');
    parts.push('');
    parts.push('```markdown');
    parts.push(opts.idePrompt);
    parts.push('```');
    parts.push('');
    parts.push('</details>');

    if (opts.usageCost) {
      parts.push(`\n*${opts.usageCost}*`);
    }
  } else {
    if (opts.interviewQuestions) {
      parts.push('#### Questions');
      parts.push(opts.interviewQuestions);
    }

    if (opts.answersTemplate) {
      parts.push('#### Your Turn: Reply to this issue');
      parts.push(
        'Copy and edit the YAML block below, and reply with it starting your comment with `/reflexion answers`:'
      );
      parts.push('');
      parts.push(opts.answersTemplate);
    }
  }

  let finalString = parts.join('\n\n');

  if (opts.plan) {
    const summaryText = isApprove
      ? 'Approved plan — copy/paste to build in your IDE (plan skill optional)'
      : 'Current plan — take it as-is to build now, or answer the questions below to refine and get an updated plan.';

    const prefix = `<details><summary><b>📋 ${summaryText}</b></summary>\n\n\`\`\`markdown\n`;
    const suffix = `\n\`\`\`\n\n</details>`;
    const wrapperLen = prefix.length + suffix.length;

    let availableSpace =
      60000 - (finalString.length - '__PLAN_PLACEHOLDER__'.length) - wrapperLen;
    const truncateNotice =
      '\\n\\n… plan truncated; full plan.md is in the run artifact `reflexion-state-<issue>`';

    let renderedPlan = opts.plan;
    if (
      renderedPlan.length > availableSpace &&
      availableSpace > truncateNotice.length
    ) {
      renderedPlan =
        renderedPlan.slice(0, availableSpace - truncateNotice.length) +
        truncateNotice;
    } else if (availableSpace <= truncateNotice.length) {
      renderedPlan = truncateNotice;
    }

    const planBlock = prefix + renderedPlan + suffix;
    finalString = finalString.replace('__PLAN_PLACEHOLDER__', () => planBlock);
  }

  return finalString;
}

/**
 * Cuts out of `text` each value of 6 characters or more of a variable whose
 * name ends in _KEY, _TOKEN, _SECRET or _PASSWORD, in any letter case. Every
 * place a value stands is marked on the text as it came, then each marked
 * stretch is replaced: values that overlap leave no part behind.
 */
function hideSecrets(text, env) {
  const values = Object.entries(env)
    .filter(([name]) => /_(KEY|TOKEN|SECRET|PASSWORD)$/i.test(name))
    .map(([, value]) => value || '')
    .filter((value) => value.length >= 6);
  const hidden = new Array(text.length).fill(false);
  for (const value of values) {
    for (
      let at = text.indexOf(value);
      at >= 0;
      at = text.indexOf(value, at + 1)
    )
      hidden.fill(true, at, at + value.length);
  }
  return [...hidden.keys()]
    .map((i) => (!hidden[i] ? text[i] : hidden[i - 1] ? '' : '[hidden]'))
    .join('');
}

const CUT_AT = 6000;
const CUT_NOTE = `\n[cut here: the reason is longer than ${CUT_AT} characters. The full text is in the log.]`;

const ERROR_MARK = '[reflexion] error:';
const WHERE_IN_RUNNER = [
  'Where to change it in this runner:',
  '- `REFLEXION_MAX_COST_USD` is a repository variable: Settings, Secrets and variables, Actions, Variables. The runner always sets it (3 when the variable is unset), so a run here always has a cost limit.',
  '- A model setting such as `MODEL_PLANNER` is set in the `env` block of the step "Run Reflexion Loop" in `.github/workflows/reflexion-issue-runner.yml`.',
].join('\n');

/**
 * What the issue comment says when the reflexion command did not finish: the
 * command's own reason and how-to, as in the Actions log, and what to do in
 * this runner. `failure` is { status, stderr, stopReason, maxCostUsd,
 * issueNumber, env, logUrl }. Secret values are cut out: see hideSecrets.
 */
function failureComment(failure) {
  const { status, maxCostUsd, issueNumber } = failure;
  // From a file: only a plain word such as `budget-exceeded` goes in a comment.
  const plain = /^[a-z-]{1,40}$/.test(failure.stopReason);
  const stopReason = plain ? failure.stopReason : undefined;
  const log = failure.logUrl
    ? `The full log: ${failure.logUrl}`
    : 'The full log is in the Actions run.';
  if (status === 3 && stopReason === 'budget-exceeded') {
    return [
      'The run stopped: a cost or token limit was reached (`budget-exceeded`).',
      `This runner's cost limit is $${maxCostUsd} for each run, from the repository variable \`REFLEXION_MAX_COST_USD\` (3 when it is unset). A limit set in an answer counts too.`,
      'To go on:\n1. Raise the limit: repository Settings, Secrets and variables, Actions, Variables, `REFLEXION_MAX_COST_USD`.\n2. Start a new run: remove the `reflexion:run` label from this issue and add it again, or run the workflow from the Actions tab.',
      `The plan so far is in the run artifact \`reflexion-state-${issueNumber}\`.`,
      log,
    ].join('\n\n');
  }
  if (status === 3 && stopReason) {
    return [`The run stopped (\`${stopReason}\`).`, log].join('\n\n');
  }
  const stderr = failure.stderr || '';
  const at = stderr.lastIndexOf(ERROR_MARK);
  // No exit code: the system ended the command (a time-out, a cancelled job).
  const code = status === null ? 'no exit code' : `exit code ${status}`;
  if (at < 0) {
    const how =
      status === null
        ? `was ended before it finished (${code})`
        : `failed with ${code}`;
    const saved = stopReason
      ? ` The saved state of the run says \`${stopReason}\`; that can be from an earlier session.`
      : '';
    return [
      `The reflexion command ${how}. It gave no reason.${saved}`,
      log,
    ].join('\n\n');
  }
  // Neither a code fence nor a comment marker of this runner can be forged.
  const all = hideSecrets(stderr.slice(at + ERROR_MARK.length), failure.env)
    .trim()
    .replace(/```/g, "'''")
    .replace(/<!--/g, '<! --');
  const reason = all.length > CUT_AT ? all.slice(0, CUT_AT) + CUT_NOTE : all;
  const named = /REFLEXION_MAX_COST_USD|MODEL_[A-Z]+/.test(reason);
  return [
    `The reflexion command stopped with an error (${code}):`,
    '```text\n' + reason + '\n```',
    ...(named ? [WHERE_IN_RUNNER] : []),
    log,
  ].join('\n\n');
}

function extractYamlBlock(text) {
  if (!text) return null;
  const regex = /```([^\n]*)\n([\s\S]*?)```/gi;
  let match;
  while ((match = regex.exec(text)) !== null) {
    const infoString = match[1];
    const content = match[2];
    const cleanInfo = infoString.trim().toLowerCase().replace(/\s+/g, ' ');

    if (
      cleanInfo === 'yaml' ||
      cleanInfo === 'yml' ||
      cleanInfo === 'yaml answers:' ||
      cleanInfo === 'yml answers:' ||
      cleanInfo === 'answers:'
    ) {
      return content;
    }

    if (cleanInfo === '') {
      const lines = content.split('\n');
      const firstNonEmptyLine = lines
        .map((l) => l.trim())
        .find((l) => l.length > 0);
      if (
        firstNonEmptyLine &&
        (firstNonEmptyLine.startsWith('runId:') ||
          firstNonEmptyLine.startsWith('answers:'))
      ) {
        return content;
      }
    }
  }
  return null;
}

function validateAnswers(yamlObj) {
  // We expect an object parseable by AnswersSchema
  return AnswersSchema.safeParse(yamlObj);
}

module.exports = {
  ERROR_MARK,
  extractRunIdMarker,
  extractProcessedCommentIdMarker,
  formatRunnerComment,
  failureComment,
  extractYamlBlock,
  validateAnswers,
};
