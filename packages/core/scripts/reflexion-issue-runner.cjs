/**
 * scripts/reflexion-issue-runner.cjs
 *
 * A .cjs file: this package is "type": "module", and the workflow starts this
 * file with plain `node`, which would read a .js file here as an ES module.
 *
 * Entry point for the GitHub action runner.
 * Communicates ONLY through issue comments and workflow artifacts. Never pushes to the repo.
 */

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const yaml = require('js-yaml');
const {
  ERROR_MARK,
  extractRunIdMarker,
  extractProcessedCommentIdMarker,
  extractYamlBlock,
  failureComment,
  formatRunnerComment,
  validateAnswers,
} = require('./reflexion-issue-runner-utils.cjs');

const RUN_ID = process.env.GITHUB_RUN_ID;
const EVENT_PATH = process.env.GITHUB_EVENT_PATH;
const TOKEN = process.env.GITHUB_TOKEN;
const WORKSPACE = process.env.GITHUB_WORKSPACE || process.cwd();

const OUT_DIR = path.join(WORKSPACE, '.reflexion-out');
const START_AGAIN =
  'To start again: remove the `reflexion:run` label from this issue and add it again, or run the workflow from the Actions tab.';

async function main() {
  if (!EVENT_PATH || !fs.existsSync(EVENT_PATH)) {
    console.error('GITHUB_EVENT_PATH is not set or file does not exist.');
    process.exit(1);
  }

  const eventPayload = JSON.parse(fs.readFileSync(EVENT_PATH, 'utf-8'));

  try {
    if (process.env.GITHUB_EVENT_NAME === 'workflow_dispatch') {
      await handleDispatchPath(eventPayload);
    } else if (process.env.GITHUB_EVENT_NAME === 'issue_comment') {
      await handleResumePath(eventPayload);
    } else if (process.env.GITHUB_EVENT_NAME === 'issues') {
      await handleStartPath(eventPayload);
    } else {
      console.log('Unhandled event type:', process.env.GITHUB_EVENT_NAME);
    }
  } catch (err) {
    console.error('Runner error:', err);
    // The run fails with the reason above in the log, comment or no comment.
    try {
      await postDiagnosticComment(eventPayload, err.message);
    } catch (postErr) {
      console.error(`The comment could not be posted: ${postErr.message}`);
    }
    process.exit(1);
  }
}

/**
 * Runs the reflexion command. Its stderr goes to the log as it comes and its
 * end is kept, so a run that is refused or stopped is reported on the issue
 * with its reason.
 */
async function runLoop(issueNumber, args) {
  const maxCostUsd = process.env.REFLEXION_MAX_COST_USD || '3';
  const result = await new Promise((resolve, reject) => {
    const child = spawn('npx', ['tsx', 'scripts/reflexion-loop.ts', ...args], {
      stdio: ['inherit', 'inherit', 'pipe'],
      env: {
        ...process.env,
        REFLEXION_MAX_COST_USD: maxCostUsd,
        // The command then says what holds here: the limit cannot be removed.
        REFLEXION_COST_LIMIT_FROM: 'runner',
      },
    });
    let stderr = '';
    child.stderr.on('data', (chunk) => {
      process.stderr.write(chunk);
      stderr = (stderr + chunk).slice(-100000);
    });
    child.on('error', reject);
    child.on('close', (status) => resolve({ status, stderr }));
  });
  if (result.status === 0 || result.status === 2) return;

  // The saved state is read only when the command gave no reason of its own
  // (a stop at a limit, or no reason at all), and never replaces one.
  let stopReason;
  if (result.status === 3 || !result.stderr.includes(ERROR_MARK)) {
    try {
      stopReason = readState()?.stopReason;
    } catch (err) {
      console.error(`The saved state could not be read: ${err.message}`);
    }
  }
  // A stop the user asked for is a normal end: the status comment says so.
  if (result.status === 3 && stopReason === 'user-stop') return;
  const server = process.env.GITHUB_SERVER_URL;
  const repo = process.env.GITHUB_REPOSITORY;
  throw new Error(
    failureComment({
      status: result.status,
      stderr: result.stderr,
      stopReason,
      maxCostUsd,
      issueNumber,
      env: process.env,
      logUrl: server && `${server}/${repo}/actions/runs/${RUN_ID}`,
    })
  );
}

/** The saved state of the run in OUT_DIR, or null when there is none. */
function readState() {
  if (!fs.existsSync(OUT_DIR)) return null;
  const stateFiles = fs
    .readdirSync(OUT_DIR)
    .filter(
      (f) =>
        f.endsWith('.json') &&
        !f.endsWith('-answers.json') &&
        !f.endsWith('-critique.json') &&
        f !== 'eval.json'
    );
  if (stateFiles.length === 0) return null;
  return JSON.parse(
    fs.readFileSync(path.join(OUT_DIR, stateFiles[0]), 'utf-8')
  );
}

async function handleDispatchPath(payload) {
  const issueNumber = payload.inputs?.issue_number;
  if (!issueNumber) {
    console.error('No issue number provided in dispatch inputs.');
    process.exit(0);
  }

  // Fetch issue details using the REST API to act like a normal labeled event
  const repo = process.env.GITHUB_REPOSITORY;
  const url = `https://api.github.com/repos/${repo}/issues/${issueNumber}`;
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      Accept: 'application/vnd.github.v3+json',
    },
  });

  if (!res.ok) {
    throw new Error(`Failed to fetch issue data: ${res.statusText}`);
  }

  const issue = await res.json();
  await handleStartPath({ issue });
}

async function handleStartPath(payload) {
  const issue = payload.issue;
  if (!issue) {
    console.error('No issue found in payload.');
    process.exit(0);
  }

  console.log(`Starting loop for issue #${issue.number}`);

  const maxRevisions = process.env.REFLEXION_MAX_REVISIONS || '3';

  const turnCount = await countTurns(issue.number);
  if (turnCount >= 10) {
    throw new Error('Hard stop: Maximum of 10 loop turns per issue reached.');
  }

  const brief = `${issue.title}\n\n${issue.body || ''}`;

  const briefFile = path.join(WORKSPACE, 'reflexion-brief.md');
  fs.writeFileSync(briefFile, brief, 'utf-8');

  console.log('Invoking reflexion-loop.ts for start...');
  await runLoop(issue.number, [
    '--brief-file',
    briefFile,
    '--repo',
    WORKSPACE,
    '--max',
    maxRevisions,
    '--out',
    OUT_DIR,
  ]);

  await postResultComment(issue.number, null);
}

async function countTurns(issueNumber) {
  const repo = process.env.GITHUB_REPOSITORY;
  const listCommentsUrl = `https://api.github.com/repos/${repo}/issues/${issueNumber}/comments?per_page=100`;

  const res = await fetch(listCommentsUrl, {
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      Accept: 'application/vnd.github.v3+json',
    },
  });
  if (!res.ok) return 0;

  const comments = await res.json();
  let count = 0;
  for (const c of comments) {
    if (
      c.user.login === 'github-actions[bot]' &&
      c.body.includes('<!-- reflexion-run:')
    ) {
      count++;
    }
  }
  return count;
}

async function downloadArtifact(runId, artifactName, token) {
  console.log(`Downloading artifact ${artifactName} from run ${runId}`);

  const repo = process.env.GITHUB_REPOSITORY;
  const listUrl = `https://api.github.com/repos/${repo}/actions/runs/${runId}/artifacts`;

  const res = await fetch(listUrl, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github.v3+json',
    },
  });

  if (!res.ok) {
    throw new Error(`Failed to list artifacts: ${res.statusText}`);
  }

  const data = await res.json();
  const artifact = data.artifacts.find((a) => a.name === artifactName);

  if (!artifact) {
    throw new Error(`Artifact ${artifactName} not found for run ${runId}`);
  }

  const downloadUrl = artifact.archive_download_url;
  const downloadRes = await fetch(downloadUrl, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  if (!downloadRes.ok) {
    throw new Error(`Failed to download artifact: ${downloadRes.statusText}`);
  }

  const arrayBuffer = await downloadRes.arrayBuffer();
  const zipFile = path.join(WORKSPACE, 'artifact.zip');
  fs.writeFileSync(zipFile, Buffer.from(arrayBuffer));

  const AdmZip = require('adm-zip');
  const zip = new AdmZip(zipFile);

  fs.mkdirSync(OUT_DIR, { recursive: true });
  zip.extractAllTo(OUT_DIR, true);

  console.log(`Artifact extracted to ${OUT_DIR}`);
}

async function verifyArtifactExists(runId, artifactName, token) {
  try {
    const repo = process.env.GITHUB_REPOSITORY;
    const listUrl = `https://api.github.com/repos/${repo}/actions/runs/${runId}/artifacts`;

    const res = await fetch(listUrl, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github.v3+json',
      },
    });

    if (!res.ok) {
      console.error(
        `Failed to list artifacts for run ${runId}: ${res.statusText}`
      );
      return false;
    }

    const data = await res.json();
    if (!data.artifacts) return false;

    const artifact = data.artifacts.find((a) => a.name === artifactName);
    return !!artifact;
  } catch (err) {
    console.error(`Error verifying artifact for run ${runId}:`, err);
    return false;
  }
}

async function handleResumePath(payload) {
  const comment = payload.comment;
  const issue = payload.issue;

  if (!comment || !issue) return;

  if (comment.user.login === 'github-actions[bot]') {
    console.log('Ignoring comment from github-actions[bot]');
    return;
  }

  if (!comment.body.startsWith('/reflexion')) {
    console.log('Not a reflexion command comment.');
    return;
  }

  console.log(`Resuming loop for issue #${issue.number}`);

  const repo = process.env.GITHUB_REPOSITORY;
  const listCommentsUrl = `https://api.github.com/repos/${repo}/issues/${issue.number}/comments?per_page=100`;

  const res = await fetch(listCommentsUrl, {
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      Accept: 'application/vnd.github.v3+json',
    },
  });

  if (!res.ok) {
    throw new Error(`Failed to list comments: ${res.statusText}`);
  }

  const comments = await res.json();

  // Idempotency check: has the bot already replied to THIS comment ID?
  for (let i = comments.length - 1; i >= 0; i--) {
    const c = comments[i];
    if (c.user.login === 'github-actions[bot]') {
      const processedId = extractProcessedCommentIdMarker(c.body);
      if (processedId === String(comment.id)) {
        console.log(
          `Comment ID ${comment.id} has already been processed by the bot. Idempotency safeguard applied.`
        );
        process.exit(0);
      }
    }
  }

  const turnCount = await countTurns(issue.number);
  if (turnCount >= 10) {
    throw new Error('Hard stop: Maximum of 10 loop turns per issue reached.');
  }

  let prevRunId = null;
  const artifactName = `reflexion-state-${issue.number}`;

  for (let i = comments.length - 1; i >= 0; i--) {
    const c = comments[i];
    if (c.user.login === 'github-actions[bot]') {
      const runId = extractRunIdMarker(c.body);
      if (runId) {
        console.log(
          `Checking if artifact exists for candidate runId: ${runId}`
        );
        const exists = await verifyArtifactExists(runId, artifactName, TOKEN);
        if (exists) {
          prevRunId = runId;
          break;
        } else {
          console.log(
            `Artifact not found or expired for runId: ${runId}. Skipping.`
          );
        }
      }
    }
  }

  if (!prevRunId) {
    const msg = `### 🚨 Prior State Not Found\n\nThe prior reflexion state could not be found. The artifact may have expired after the 14-day retention period, or the previous runs failed to produce a valid state.\n\n${START_AGAIN}`;
    await createIssueComment(issue.number, msg);
    process.exit(1);
  }

  // Download the artifact first, because we want to extract the state/questions
  // and we also need it for resume if the comment is valid.
  try {
    await downloadArtifact(prevRunId, artifactName, TOKEN);
  } catch (err) {
    const msg = `### 🚨 Failed to Download Prior State\n\nFailed to download prior state artifact for run ID \`${prevRunId}\`: ${err.message}\n\n${START_AGAIN}`;
    await createIssueComment(issue.number, msg);
    process.exit(1);
  }

  // Parse and validate the comment body
  let yamlBlock = null;
  let parsedYaml = null;
  let parseErrorMsg = null;

  try {
    yamlBlock = extractYamlBlock(comment.body);
    if (!yamlBlock) {
      throw new Error(
        'No YAML block found in your comment. Please ensure your response contains a code block with answers starting with \`\`\`yaml answers:\`\`.'
      );
    }

    try {
      parsedYaml = yaml.load(yamlBlock);
    } catch (e) {
      throw new Error(
        `Failed to parse the YAML block. Please ensure it has valid YAML syntax. Details: ${e.message}`
      );
    }

    const validation = validateAnswers(parsedYaml);
    if (!validation.success) {
      const errors = validation.error.issues
        .map((err) => `- \`${err.path.join('.')}\`: ${err.message}`)
        .join('\n');
      throw new Error(`YAML block schema validation failed:\n${errors}`);
    }
  } catch (err) {
    parseErrorMsg = err.message;
  }

  if (parseErrorMsg) {
    // We had an answer-parsing/validation failure!
    // Post a helpful comment with a copy-paste-ready answers template.
    let answersTemplate = null;
    try {
      const stateFiles = fs
        .readdirSync(OUT_DIR)
        .filter(
          (f) =>
            f.endsWith('.json') &&
            !f.endsWith('-answers.json') &&
            !f.endsWith('-critique.json') &&
            f !== 'eval.json'
        );
      if (stateFiles.length > 0) {
        const statePath = path.join(OUT_DIR, stateFiles[0]);
        const state = JSON.parse(fs.readFileSync(statePath, 'utf-8'));
        if (state.interview && state.interview.questions) {
          answersTemplate = `\`\`\`yaml answers:\nrunId: "${prevRunId}"\n# directive: "approve"\ndecisions:\n`;
          state.interview.questions.forEach((q) => {
            answersTemplate += `  - id: "${q.id}"\n    answer: ""\n`;
          });
          answersTemplate += '```';
        }
      }
    } catch (e) {
      console.warn(
        'Failed to read state file for error template generation:',
        e
      );
    }

    if (!answersTemplate) {
      answersTemplate = `\`\`\`yaml answers:\nrunId: "${prevRunId}"\n# directive: "approve"\ndecisions:\n  - id: "question_id_here"\n    answer: ""\n\`\`\``;
    }

    const msg = `### 🚨 Malformed answers submission\n\nThere was an issue processing your response:\n\n${parseErrorMsg}\n\n#### Please reply again using this copy-paste-ready template:\n\n${answersTemplate}`;
    await createIssueComment(issue.number, msg);
    process.exit(1);
  }

  const answersFile = path.join(WORKSPACE, 'reflexion-answers.yaml');
  fs.writeFileSync(
    answersFile,
    `\`\`\`yaml answers:\n${yamlBlock}\n\`\`\``,
    'utf-8'
  );

  console.log('Invoking reflexion-loop.ts for resume...');
  await runLoop(issue.number, ['--resume', OUT_DIR, '--answers', answersFile]);

  await postResultComment(issue.number, comment.id);
}

async function postResultComment(issueNumber, triggeringCommentId) {
  const state = readState();
  if (!state) {
    throw new Error('No state file generated.');
  }

  let scoreTable = '| Rev | Score |\n|---|---|\n';
  if (state.critiques) {
    state.critiques.forEach((c, idx) => {
      scoreTable += `| ${idx + 1} | ${c.score}/10 |\n`;
    });
  }

  // A run the user stopped has no open questions, whatever the state holds.
  const stoppedByUser = state.stopReason === 'user-stop';
  let verdict = 'stop';
  if (state.stopReason === 'passed') verdict = 'approve';
  else if (state.stopReason === 'max-revisions')
    verdict =
      'the plan did not pass before the revisions ran out (`max-revisions`), so it is not approved.';
  else if (state.stopReason === 'budget-exceeded') verdict = state.stopReason;
  else if (stoppedByUser)
    verdict = `stopped, as your answer asked (\`directive: stop\`). ${START_AGAIN}`;
  else if (state.interview) verdict = state.interview.recommendation;

  let interviewQuestions = null;
  let answersTemplate = null;

  if (!stoppedByUser && state.interview && state.interview.questions) {
    interviewQuestions = state.interview.questions
      .map((q) => `**${q.id}**: ${q.question}\n*Why: ${q.why}*`)
      .join('\n\n');
    answersTemplate = `\`\`\`yaml answers:\nrunId: "${RUN_ID}"\n# directive: "approve"\ndecisions:\n`;
    state.interview.questions.forEach((q) => {
      answersTemplate += `  - id: "${q.id}"\n    answer: ""\n`;
    });
    answersTemplate += '```';
  }

  let usageCost = `Total tokens: ${state.usage?.totalTokens || 0} (Cost: $${state.usage?.costUsd || 0})`;

  let idePrompt = null;
  if (verdict === 'approve') {
    const promptPath = path.join(OUT_DIR, 'ide-prompt.md');
    if (fs.existsSync(promptPath)) {
      idePrompt = fs.readFileSync(promptPath, 'utf-8');
    }
  }

  let plan = null;
  const planPath = path.join(OUT_DIR, 'plan.md');
  if (fs.existsSync(planPath)) {
    plan = fs.readFileSync(planPath, 'utf-8');
  }

  let commentBody = formatRunnerComment({
    runId: RUN_ID,
    triggeringCommentId: triggeringCommentId,
    scoreTable,
    adjudicatorVerdict: verdict,
    interviewQuestions,
    answersTemplate,
    usageCost,
    idePrompt,
    plan,
  });

  if (state.criticDegraded) {
    commentBody =
      'WARNING: Critique ran in fallback mode (Gemini 3.1 Pro) because the Claude API was unavailable — model separation was reduced; review this plan with extra scrutiny.\n\n' +
      commentBody;
  }

  await createIssueComment(issueNumber, commentBody);

  if (verdict === 'approve') {
    await applyApprovedLabel(issueNumber);
  }
}

async function postDiagnosticComment(payload, errorMsg) {
  const issueNumber = payload.issue?.number || payload.inputs?.issue_number;
  if (!issueNumber) return;

  const triggeringCommentId = payload.comment?.id;

  const commentBody = formatRunnerComment({
    runId: RUN_ID,
    triggeringCommentId,
    diagnostic: errorMsg,
  });

  await createIssueComment(issueNumber, commentBody);
}

async function createIssueComment(issueNumber, body) {
  const repo = process.env.GITHUB_REPOSITORY;
  const url = `https://api.github.com/repos/${repo}/issues/${issueNumber}/comments`;

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      Accept: 'application/vnd.github.v3+json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ body }),
  });

  if (!res.ok) {
    console.error(`Failed to post comment: ${res.statusText}`);
  }
}

async function applyApprovedLabel(issueNumber) {
  const repo = process.env.GITHUB_REPOSITORY;
  const url = `https://api.github.com/repos/${repo}/issues/${issueNumber}/labels`;

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      Accept: 'application/vnd.github.v3+json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ labels: ['reflexion:approved'] }),
  });

  if (!res.ok) {
    console.error(`Failed to apply label: ${res.statusText}`);
  }
}

main().catch((err) => {
  console.error('Fatal error in runner:', err);
  process.exit(1);
});
