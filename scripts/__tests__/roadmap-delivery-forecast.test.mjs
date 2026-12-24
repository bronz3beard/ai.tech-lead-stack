// The roadmap-delivery-forecast skill, its launcher and its guide against the
// owner's rules and against the delivery-forecast script. Sentences and
// numbers that the script owns are compared with the script's own constants,
// so the text cannot drift from the tool.
import { describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as df from '../delivery-forecast.mjs';
import { MIN_SAMPLE } from '../ai-impact-baseline.mjs';
import { SEARCH_CAP } from '../slice-baseline.mjs';
import {
  BEFORE_AI,
  CUTOFF_GAP_WEEKS,
  MAX_CONTRIBUTOR_CHANGE,
  MAX_NEW_SHARE,
  MIN_TYPE_OVERLAP,
  NO_UPPER_LIMIT,
  RANGE_HIGH,
  RANGE_LOW,
  RESAMPLES,
  SLOWEST,
  SLOWEST_WINDOW_WEEKS,
} from '../forecast/baseline.mjs';
import { COLUMNS } from '../forecast/items.mjs';
import { MIN_WEEKS_TO_SIMULATE, TRIALS } from '../forecast/simulate.mjs';

const NAME = 'roadmap-delivery-forecast';
const root = fileURLToPath(new URL('../..', import.meta.url));
const read = (file) => fs.readFileSync(`${root}${file}`, 'utf8');
// Prettier wraps prose, also inside a list or a quote: compare on one line.
const flat = (text) => text.replace(/\s*\n\s*(>\s*)?/g, ' ');
const skill = () => flat(read(`.ai/skills/${NAME}.md`));
const holds = (text, terms, what) => {
  for (const term of terms)
    assert.ok(text.includes(term), `${what} does not hold: ${term}`);
};
const inOrder = (places, what) => {
  assert.ok(!places.includes(-1), `${what}: one is missing (${places})`);
  const sorted = [...places].sort((a, b) => a - b);
  assert.deepStrictEqual(places, sorted, `${what}: out of order`);
};
const nth = (share) => `${Math.round(share * 100)}th`;
const STEPS = [
  'Roadmap in',
  'Review document',
  'Velocity',
  'Pace from a baseline',
  'User stories',
  'Slices',
  'Date forecast',
  'Report',
];

describe('roadmap-delivery-forecast: the skill', () => {
  it('is an orchestrator over three phases that requires no other skill', () => {
    const [, front] = /^---\n([\s\S]*?)\n---\n/.exec(
      read(`.ai/skills/${NAME}.md`)
    );
    holds(
      front,
      [
        `name: ${NAME}`,
        'kind: orchestrator',
        'spans: [intent, specify, plan]',
        '- four-pillars',
        '- user-sovereignty',
      ],
      'frontmatter'
    );
    assert.ok(!/^requires:/m.test(front), 'the skill requires another skill');
    // Every suggested skill is offered by a step.
    const [, list] = /^suggests:\s*\[([^\]]*)\]/m.exec(front);
    for (const name of list.split(',').map((n) => n.trim()))
      assert.ok(skill().includes(`\`${name}\``), `no step offers ${name}`);
  });

  it('runs the eight steps in the order the owner gave', () => {
    const rows = STEPS.map((step, i) =>
      skill().search(new RegExp(`\\| ${i + 1} +\\| ${step} +\\|`))
    );
    inOrder(rows, 'the eight steps');
    holds(skill(), ['The user may stop after step 2, 4 or 5.'], 'run order');
  });

  it('asks before it turns a vague roadmap into an architecture', () => {
    holds(
      read(`.ai/skills/${NAME}.md`),
      [
        'Your roadmap is a high-level idea. May I use the design-to-architecture skill to turn it into an architecture first? You will get a document to review before anything is built on it.',
      ],
      'the skill'
    );
    holds(
      skill(),
      [
        'A roadmap may be a high-level idea and not a tidy document.',
        '`feature-design-assistant` is listed',
        'Never load or run the design-to-architecture skill without this answer.',
      ],
      'step 1'
    );
  });

  it('writes one review document with its sections in order', () => {
    const sections = [
      '`## The roadmap as given`',
      '`## Assumptions`',
      '`## Actors and journeys`',
      '`## Architecture`',
      '`## Decisions and open questions`',
      '`## Features`',
      '`## How this feeds the later steps`',
    ].map((heading) => skill().indexOf(heading));
    inOrder(sections, 'the sections of the review document');
    holds(
      skill(),
      ['`roadmap-review.md`', '`from you`', '`inferred`', 'Two approvals.'],
      'step 2'
    );
  });

  it('loads skills with get_skills and its four fields, never from disk', () => {
    holds(
      skill(),
      [
        '`get_skills`',
        '`list_skills`',
        '`skillName`, `projectName`, `model`, `agent`',
        'Never open a file under `.ai/skills/`.',
        'No optional pack (PM, HR, design) is ever required.',
      ],
      'Phase 0'
    );
    assert.ok(!/`get_skill`/.test(skill()), 'the skill names get_skill');
  });

  it('names no editor, no owner and no machine', () => {
    for (const text of [skill(), read(`.agents/workflows/${NAME}.md`)])
      assert.deepStrictEqual(
        text.match(/Claude|Cursor|Antigravity|Copilot|Windsurf|\/Users\//g),
        null
      );
  });

  // The launcher is generated: it loads the skill, which holds the run order.
  it('has a launcher that loads it, and the skill holds the run-order line', () => {
    const launcher = flat(read(`.agents/workflows/${NAME}.md`));
    holds(launcher, [`skillName: "${NAME}"`], 'the launcher');
    assert.ok(
      /\*\*Run the eight steps in order\*\*: .*velocity\./.test(flat(skill())),
      'the skill has no run-order line'
    );
    const old = /get_skill`|Chat UI/.test(launcher);
    assert.ok(!old, 'the launcher names get_skill or a chat page');
  });
});

describe('roadmap-delivery-forecast: velocity and pace, as the script works', () => {
  it('holds the three fixed sentences of the script, word for word', () => {
    const [, zone] =
      /### Fixed sentences[\s\S]*?```text\n([\s\S]*?)```/.exec(
        read(`.ai/skills/${NAME}.md`)
      ) ?? [];
    const pace = zone?.split('\n').includes(df.PACE_NOTICE);
    assert.ok(pace, 'skill does not hold the pace notice');
    assert.deepStrictEqual(zone.trim().split('\n'), [
      df.PACE_NOTICE,
      df.COMPARE_NOTICE,
      df.FORECAST_NOTICE,
    ]);
    // The owner's wording: the script may not move away from it either.
    assert.deepStrictEqual(
      [df.PACE_NOTICE, df.COMPARE_NOTICE, df.FORECAST_NOTICE],
      [
        'Pace: {n}% ({low}% to {high}%) against {baseline}. This percentage is an estimate. Work can be slower in practice.',
        'This compares two periods. It does not show what caused the change.',
        'These dates are a forecast from past work. They are a range, not a commitment.',
      ]
    );
    holds(
      skill(),
      [
        `"${BEFORE_AI}" or "${SLOWEST}"`,
        `"${NO_UPPER_LIMIT}"`,
        df.MATCH_NOTE,
        df.SLOWEST_NOTE,
      ],
      'the skill'
    );
    // The guide holds it in the worked example and in its own text.
    const guide = read('docs/roadmap-delivery-forecast.md');
    assert.ok(flat(guide).split(df.SLOWEST_NOTE).length > 2);
  });

  it('names only flags that the script takes', () => {
    const named = new Set(skill().match(/--[a-z][a-z-]+/g));
    named.delete('--detect-only'); // a flag of the ai-impact-baseline tool
    for (const flag of named) {
      let message = '';
      try {
        df.parseArgs([flag, 'x']);
      } catch (err) {
        ({ message } = err);
      }
      assert.ok(!message.startsWith('unknown argument'), `${flag}: ${message}`);
    }
    holds(
      skill(),
      ['--history', '--items', '--weekly', '--as-of', '--done-column'],
      'step 3'
    );
    holds(skill(), ['--cutoff', '--baseline-work', '--match'], 'step 4');
  });

  it('takes velocity from four sources; only the agent reads a board', () => {
    holds(
      skill(),
      [
        'A board URL (ClickUp or any other kanban board)',
        '**the agent** reads the board with a tool it has and writes the hand-over file',
        "a tracker's export is not the hand-over format",
        'shows the user that file before using it',
        'matches column names without regard to letter case',
        'The tool never reads a tracker board. With `--history` it asks GitHub for merged pull requests through `gh`; that is its only network call.',
        ...COLUMNS.map((column) => `| \`${column}\``),
        '`date_done`',
        'confirm on your board',
        `Under ${MIN_SAMPLE} whole weeks`,
        `more than ${SEARCH_CAP} merged pull requests`,
      ],
      'step 3'
    );
  });

  it('never works pace out from velocity, and names the baseline work', () => {
    const many = RESAMPLES.toLocaleString('en-US');
    const pct = (share) => `${Math.round(share * 100)}%`;
    holds(
      skill(),
      [
        'It is never worked out from velocity',
        'The period before agent-assisted work.',
        "Else the team's slowest sustained period.",
        'Different technical work is often not comparable',
        '`ai-impact-baseline` tool',
        'The forecast tool does not find that day itself.',
        df.UNNAMED_BASELINE,
        '"(inferred)"',
        `the ${SLOWEST_WINDOW_WEEKS} weeks in a row`,
        `needs ${2 * SLOWEST_WINDOW_WEEKS} whole weeks`,
        `the first ${CUTOFF_GAP_WEEKS} weeks after it belong to neither period`,
        `the ${nth(RANGE_LOW)} to the ${nth(RANGE_HIGH)} percentile`,
        `${many} seeded resamples`,
        `overlap under ${pct(MIN_TYPE_OVERLAP)}`,
        `more than ${pct(MAX_CONTRIBUTOR_CHANGE)} of the larger team`,
        `more than ${pct(MAX_NEW_SHARE)} of the current contributors were not in the baseline`,
        `From ${df.MIN_MATCHED} matched items with a start date on`,
        'The tool does not turn them into scope, and they do not change the dates.',
      ],
      'step 4'
    );
  });
});

// A project linked the way `install.sh --link` links one: its `.ai` is a link
// to the `.ai` of a toolbox clone. The clone here holds the runner, a link to
// the real scripts, and the package.json that names the tools. Nothing has
// recorded mission alignment yet. The step-7 files are in place.
const linkedProject = (t) => {
  const made = (prefix) => fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const [toolbox, project, bin] = ['tls-clone-', 'tls-linked-', 'tls-rtk-'].map(
    made
  );
  t.after(() => {
    for (const dir of [toolbox, project, bin])
      fs.rmSync(dir, { recursive: true, force: true });
  });
  fs.mkdirSync(path.join(toolbox, '.ai'));
  fs.copyFileSync(`${root}.ai/rtk-run`, path.join(toolbox, '.ai/rtk-run'));
  fs.chmodSync(path.join(toolbox, '.ai/rtk-run'), 0o755);
  fs.copyFileSync(`${root}package.json`, path.join(toolbox, 'package.json'));
  fs.symlinkSync(`${root}scripts`, path.join(toolbox, 'scripts'));
  fs.symlinkSync(path.join(toolbox, '.ai'), path.join(project, '.ai'));
  // rtk may be absent here: a stand-in that runs `sh <args>`.
  fs.writeFileSync(path.join(bin, 'rtk'), '#!/bin/sh\nshift\nexec sh "$@"\n', {
    mode: 0o755,
  });
  const out = path.join(project, '.tls/output/roadmap-delivery-forecast');
  fs.mkdirSync(path.join(out, 'slices'), { recursive: true });
  fs.copyFileSync(
    `${root}scripts/__tests__/fixtures/forecast-example-items.csv`,
    path.join(out, 'items.csv')
  );
  fs.copyFileSync(
    `${root}scripts/__tests__/fixtures/slice-set-valid.md`,
    path.join(out, 'slices/sign-in.md')
  );
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}` };
  return { project, toolbox, env };
};

// The skill's step-7 bash block with every placeholder filled in.
const stepSevenCommand = () => {
  const [, title] = /^# Slice set: (.+)\n/.exec(
    read('scripts/__tests__/fixtures/slice-set-valid.md')
  );
  const [, block] = /```bash\n([\s\S]*?)```/.exec(
    read(`.ai/skills/${NAME}.md`)
  );
  const days = ['2026-11-16', '2026-08-03', '2026-11-16'];
  return block
    .replace(/<day>/g, () => days.shift())
    .replace('<name>', 'the checkout rebuild (inferred)')
    .replace('<title>:<id>,<id>', `${title}:W0-1,W1-1`)
    .replace('<file name>', 'sign-in')
    .replace('<feature>:<low>-<high>', 'Pay by card (web):5-15');
};

describe('roadmap-delivery-forecast: stories, slices, dates and the report', () => {
  // What get_skills really answers for a pack skill is tested with the real
  // handler in packages/core/src/mcp-server/__tests__/pack-skill.test.ts.
  it('asks get_skills for the PM skill, else writes stories from the template', () => {
    const check = skill().includes('run check-story <story file>');
    assert.ok(check, 'skill does not name check-story');
    holds(
      skill(),
      [
        'Ask for `pm-story-augmenter` with `get_skills`',
        'The PM pack is not installed. The stories were written from `user-story-template` alone.',
        'Load `user-story-template` with `get_skills`',
        'This path needs no optional pack.',
        'story not checked by the script',
        'the missing-section warning of `user-story-template`',
        'The user then knows that the output needs a review.',
      ],
      'step 5'
    );
    const pm = read('.ai/pm-skills/pm-story-augmenter.md');
    assert.match(pm, new RegExp(`^suggests:[^\\]]*${NAME}`, 'm'));
  });

  it('takes slices from the slicer, and a stated range for what is not sliced', () => {
    holds(
      skill(),
      [
        'Load `vertical-slice-decomposer` with `get_skills`',
        '`check-slice`',
        '"stated, not sliced"',
      ],
      'step 6'
    );
  });

  it('describes the dates with the numbers of the script', () => {
    const trials = TRIALS.toLocaleString('en-US');
    holds(
      skill(),
      [
        `**${MIN_WEEKS_TO_SIMULATE} whole weeks or more:** a simulation of ${trials} trials`,
        `**${MIN_SAMPLE} to ${MIN_WEEKS_TO_SIMULATE - 1} whole weeks:**`,
        `"${df.LOW_CONFIDENCE}"`,
        `**Under ${MIN_SAMPLE} whole weeks:** no dates.`,
        '50%, 85% and 95%',
        `default ${df.GROWTH}`,
        `at most ${df.MAX_SCOPE}`,
        'never taken from the clock',
        'forecast not computed',
        `"${df.REFORECAST}"`,
      ],
      'steps 7 and 8'
    );
  });

  it('names every flag of the script', () => {
    const header = read('scripts/delivery-forecast.mjs').split('*/')[0];
    const flags = [...new Set(header.match(/--[a-z][a-z-]+/g))];
    assert.ok(flags.length >= 13, `the header names ${flags.length} flags`);
    holds(skill(), flags, 'the skill');
  });

  it('gives a command that runs through the runner as it is written', (t) => {
    // A project as the skill leaves it: its files under the write scope, a
    // baseline name with spaces and "(inferred)", a slice set whose title is
    // not its file name.
    const out = '.tls/output/roadmap-delivery-forecast';
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tls-forecast-run-'));
    const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'tls-fake-rtk-'));
    t.after(() => {
      for (const made of [dir, bin])
        fs.rmSync(made, { recursive: true, force: true });
    });
    // rtk may be absent here: a stand-in that runs `sh <args>`.
    fs.writeFileSync(
      path.join(bin, 'rtk'),
      '#!/bin/sh\nshift\nexec sh "$@"\n',
      {
        mode: 0o755,
      }
    );
    fs.mkdirSync(path.join(dir, out, 'slices'), { recursive: true });
    fs.mkdirSync(path.join(dir, '.ai'));
    fs.symlinkSync(`${root}.ai/rtk-run`, path.join(dir, '.ai/rtk-run'));
    fs.mkdirSync(path.join(dir, '.tls'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.tls/mission-alignment.json'), '{}\n');
    fs.copyFileSync(
      `${root}scripts/__tests__/fixtures/forecast-example-items.csv`,
      path.join(dir, out, 'items.csv')
    );
    const set = read('scripts/__tests__/fixtures/slice-set-valid.md');
    const [, title] = /^# Slice set: (.+)\n/.exec(set);
    fs.writeFileSync(path.join(dir, out, 'slices/sign-in.md'), set);

    const [, block] = /```bash\n([\s\S]*?)```/.exec(
      read(`.ai/skills/${NAME}.md`)
    );
    const days = ['2026-11-16', '2026-08-03', '2026-11-16'];
    const command = block
      .replace(/<day>/g, () => days.shift())
      .replace('<name>', 'the checkout rebuild (inferred)')
      .replace('<title>:<id>,<id>', `${title}:W0-1,W1-1`)
      .replace('<file name>', 'sign-in')
      .replace('<feature>:<low>-<high>', 'Pay by card (web):5-15');
    assert.doesNotMatch(command, /<[a-z]/, 'a placeholder is left');
    assert.match(command, /^\.\/\.ai\/rtk-run run delivery-forecast /);
    const run = spawnSync('bash', ['-c', command], {
      cwd: dir,
      encoding: 'utf8',
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
    });
    assert.strictEqual(run.status, 0, run.stdout + run.stderr);
    holds(
      run.stdout,
      [
        'Work the baseline covered: the checkout rebuild (inferred).',
        `- ${title}: based on 2 similar completed items`,
        `| ${title} |`,
        '| Pay by card (web) | 5 | 15 | stated |',
        'Start: 2026-11-16.',
      ],
      'the output'
    );
    holds(
      skill(),
      ['`# Slice set: <title>`', 'not the file name'],
      'step 7 on the name of a sliced feature'
    );
  });

  it('records mission alignment before the first tool run of a linked project', (t) => {
    const { project, toolbox, env } = linkedProject(t);
    const command = stepSevenCommand();
    const refused = spawnSync('bash', ['-c', command], { cwd: project, env });
    assert.strictEqual(refused.status, 1, 'the runner did not refuse');
    assert.match(String(refused.stdout), /verify_mission_alignment/);

    // The MCP server records alignment in the project, not in the clone.
    const record = [
      `import { AlignmentService } from '${root}packages/core/src/lib/skills/alignment-service.ts';`,
      `import { AlignmentHandlers } from '${root}packages/core/src/mcp-server/handlers/alignment.ts';`,
      `const handlers = new AlignmentHandlers(new AlignmentService(${JSON.stringify(project)}));`,
      `const answer = await handlers.handleVerifyMissionAlignment({ agent: 'a', projectName: 'p' });`,
      'process.exit(answer.isError ? 1 : 0);',
    ].join('\n');
    const script = path.join(toolbox, 'record.mts');
    fs.writeFileSync(script, record);
    const tsx = path.join(root, 'packages/core/node_modules/.bin/tsx');
    const recorded = spawnSync(tsx, [script], { encoding: 'utf8' });
    assert.strictEqual(recorded.status, 0, recorded.stderr);
    assert.ok(fs.existsSync(path.join(project, '.tls/mission-alignment.json')));
    assert.ok(
      !fs.existsSync(path.join(toolbox, '.ai/.mission-alignment.json'))
    );

    const run = spawnSync('bash', ['-c', command], {
      cwd: project,
      encoding: 'utf8',
      env,
    });
    assert.strictEqual(run.status, 0, run.stdout + run.stderr);
    holds(
      skill(),
      [
        'call `verify_mission_alignment` once, with `agent` and `projectName`',
        'Mission alignment not recorded yet',
      ],
      'Phase 0 on the tool runner'
    );
    const phase0 = skill().indexOf('`verify_mission_alignment`');
    const firstRun = skill().search(/\.\/\.ai\/rtk-run run [a-z]/);
    assert.ok(phase0 >= 0 && firstRun >= 0, 'the call or the run is missing');
    assert.ok(phase0 < firstRun, 'the first tool run comes before alignment');
  });

  it('writes a linked project files into the project, not into the shared clone', (t) => {
    const { project, toolbox, env } = linkedProject(t);
    fs.mkdirSync(path.join(project, '.tls'), { recursive: true });
    fs.writeFileSync(path.join(project, '.tls/mission-alignment.json'), '{}\n');
    const scope = '.tls/output/roadmap-delivery-forecast';
    // The files the step-7 block names are in the project, not in the clone
    // that every linked project shares.
    assert.ok(fs.existsSync(path.join(project, scope, 'items.csv')));
    assert.ok(!fs.existsSync(path.join(toolbox, scope)));
    const command = stepSevenCommand();
    assert.ok(command.includes(scope), 'the block names another folder');
    assert.ok(!command.includes('.ai/output'), 'a path is left in the clone');
    const run = spawnSync('bash', ['-c', command], {
      cwd: project,
      encoding: 'utf8',
      env,
    });
    assert.strictEqual(run.status, 0, run.stdout + run.stderr);
    holds(
      skill(),
      [
        "in the project's root folder, never under `.ai`",
        'every project linked to it shares',
        'If `.tls/.gitignore` is missing, create it holding the one line `*`',
      ],
      'where the files go'
    );
    assert.ok(!skill().includes('test -L'), 'the skill still asks');
    holds(
      flat(read('docs/roadmap-delivery-forecast.md')),
      [
        'The skill saves its files in your project, under `.tls/output/roadmap-delivery-forecast/`',
      ],
      'the guide'
    );
  });

  it('has a rule for every point where a tool stops, worded after the tool', (t) => {
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'tls-no-repo-'));
    t.after(() => fs.rmSync(empty, { recursive: true, force: true }));
    const node = (script, args) =>
      spawnSync(process.execPath, [`${root}scripts/${script}`, ...args], {
        cwd: empty,
        encoding: 'utf8',
      });
    const items = `${root}scripts/__tests__/fixtures/forecast-example-items.csv`;
    const history = ['--items', items, '--as-of', '2026-11-16'];

    // No repository: the day agent-assisted work began cannot be detected.
    const detect = node('ai-impact-baseline.mjs', ['--detect-only']);
    const { status } = JSON.parse(detect.stdout);
    assert.strictEqual(status, 'no_repo');
    holds(
      skill(),
      [
        `On \`cutoff_unknown\` or \`${status}\`, ask the user for the day.`,
        'When the user does not know it, pass no `--cutoff`: the baseline is then the slowest period.',
      ],
      'step 4 on a day that is not found'
    );

    // A wrong date: empty weeks at an end of the history stop the tool.
    const late = node('delivery-forecast.mjs', [
      ...['--items', items, '--as-of', '2027-11-16'],
    ]);
    assert.strictEqual(late.status, df.EXIT_USAGE);
    holds(
      skill(),
      [
        `when ${df.MAX_EMPTY_END_WEEKS} or more whole weeks in a row have nothing finished`,
        'the tool stops and names them',
        'Check the as-of day and the done dates with the user',
        "not before the history's first day",
      ],
      'step 3 on a wrong date'
    );

    // A cutoff outside the history is an error of the tool.
    const outside = node('delivery-forecast.mjs', [
      ...history,
      '--cutoff',
      '2025-01-01',
    ]);
    assert.strictEqual(outside.status, df.EXIT_USAGE);
    const [said] = /^--cutoff is outside the history/.exec(outside.stderr);
    holds(
      skill(),
      [`its error starts \`${said}:\``, 'run again without `--cutoff`'],
      'step 4 on a rejected day'
    );
    holds(
      skill(),
      [
        `**The tool stops with an error (exit code ${outside.status}):**`,
        'Never work a number out by hand',
      ],
      'step 7 on an error'
    );

    // Under 5 whole weeks: no velocity, so no pace and no dates.
    const short = node('delivery-forecast.mjs', ['--weekly', '4,6,5,7']);
    assert.strictEqual(short.status, 0);
    assert.ok(short.stdout.includes(df.NO_VELOCITY));
    holds(
      skill(),
      [
        `Under ${MIN_SAMPLE} whole weeks**, or no history at all`,
        'When there is no more to give',
        'no velocity, no pace and no dates can be worked out',
        'stop after step 2, or go on to steps 5 and 6',
      ],
      'step 3 on too little history'
    );

    // Under 10 whole weeks there is no 85% column.
    const few = node('delivery-forecast.mjs', [
      ...['--weekly', '4,6,5,7,3,5'],
      ...['--scope', 'a:8-12', '--start', '2026-11-16'],
    ]);
    assert.ok(few.stdout.includes('| Feature | Earliest | Likely | Latest |'));
    assert.ok(!few.stdout.includes('| 85% |'), 'an 85% date under 10 weeks');
    holds(
      skill(),
      [
        `under ${MIN_WEEKS_TO_SIMULATE} whole weeks: the latest date, marked "${df.LOW_CONFIDENCE}"; under ${MIN_SAMPLE}: no forecast`,
      ],
      'step 8, the summary'
    );

    // A loaded skill that stops, and a section the input lacks.
    holds(
      skill(),
      [
        'or stops before it delivers its result',
        'the slicer is not listed or stops',
        'Write `None` only where the template offers `None` and the input says that there is nothing.',
        'goes into `## Open questions`, with an owner',
      ],
      'the fallbacks'
    );
  });

  it('names every number of our own, and the flags as the tool takes them', () => {
    // The tool's line names every number of our own...
    holds(
      df.OURS,
      [
        `the ${CUTOFF_GAP_WEEKS} weeks after a cutoff that count for neither period, when at least ${MIN_SAMPLE} whole weeks are left after them`,
        `the growth factor of ${df.GROWTH} on sliced work`,
        'the low, typical and high rates at the 15th, 50th and 85th percentiles',
        `the three dates for ${MIN_SAMPLE} to ${MIN_WEEKS_TO_SIMULATE - 1} weeks (under ${MIN_SAMPLE} weeks no forecast)`,
        `${df.MIN_MATCHED} matched items with a start date before their working days are printed`,
        `the three comparability rules and their limits (${MIN_TYPE_OVERLAP * 100}%, ${MAX_CONTRIBUTOR_CHANGE * 100}%, ${MAX_NEW_SHARE * 100}%)`,
      ],
      "the tool's line"
    );
    // ...and step 8 quotes the tool's two lines unchanged. Table cells are
    // padded: one space stands for any run of them.
    holds(
      skill().replace(/ +/g, ' '),
      [
        df.ESTABLISHED,
        df.OURS,
        '| `--start <day>` | the day the work starts; needed with `--scope` or `--slice-set`;',
        '| `--as-of <day>` | the last day of the history, counted in: with `--history` usually today, confirmed with the user; with `--items` the day the hand-over was written |',
        "or the merge commit's full hash from git",
      ],
      'step 8 and the flags'
    );
  });

  it('says what the tool does not do, and separates practice from our own', () => {
    holds(
      skill(),
      [
        'It does not find the day agent-assisted work began.',
        'It does not call a tracker or open a board.',
        'no `forecast.json`',
        'It lists assumptions, not risks.',
        'It does not turn the working days of matched items into a scope.',
        'Established practice:',
        'Our own construction:',
      ],
      'the skill'
    );
  });
});

describe('roadmap-delivery-forecast: the guide', () => {
  const guide = () => read(`docs/${NAME}.md`);
  const EXAMPLE = [
    '--items',
    'scripts/__tests__/fixtures/forecast-example-items.csv',
    '--as-of',
    '2026-11-16',
    '--baseline-work',
    'the checkout rebuild (inferred)',
    '--match',
    'refunds:W0-2,W1-1,W2-0,W3-5,W5-3,W6-2,W7-1,W8-0,W13-1,W14-0',
    '--match',
    'search:W1-3,W2-2',
    '--scope',
    'refunds:8-12',
    '--scope',
    'search:5-15',
    '--start',
    '2026-11-16',
  ];

  it('defines every term before it uses it', () => {
    const text = fs.existsSync(`${root}docs/${NAME}.md`) ? flat(guide()) : '';
    for (const term of [
      'Pace',
      'Velocity',
      'Baseline',
      'Current period',
      'Scope',
      'Slice',
      'Whole week',
      'Percentile',
      'Resample',
      'Seed',
      'UTC',
    ])
      assert.ok(
        text.includes(`| **${term}**`),
        `guide does not define "${term}"`
      );
    holds(text, [`(n% to ${NO_UPPER_LIMIT})`], 'the guide on the range');
  });

  it('says that the weeks right after a cutoff count for neither period', () => {
    const run = spawnSync(
      process.execPath,
      [
        `${root}scripts/delivery-forecast.mjs`,
        ...EXAMPLE.slice(0, 4),
        ...['--cutoff', '2026-09-21'],
      ],
      { cwd: root, encoding: 'utf8' }
    );
    const [, end] = /^Baseline \(.*\): \S+ to (\S+),/m.exec(run.stdout);
    const [, start] = /^Current: (\S+) to/m.exec(run.stdout);
    const days = (Date.parse(start) - Date.parse(end)) / 864e5 - 1;
    assert.strictEqual(days, CUTOFF_GAP_WEEKS * 7, run.stdout);
    const [, pace] = /### Diagram 2[^`]*```mermaid\n([\s\S]*?)```/.exec(
      guide()
    );
    const gap = `the ${CUTOFF_GAP_WEEKS} weeks after it count for neither period`;
    holds(
      flat(pace),
      [`${gap} when at least ${MIN_SAMPLE} whole weeks are left after them`],
      'diagram 2'
    );
    holds(flat(guide()), [`${gap}, when at least`], 'the guide');
  });

  it('draws the steps of diagram 1 in the order they run', () => {
    const [, chain] = /### Diagram 1[^`]*```mermaid\n([\s\S]*?)```/.exec(
      guide()
    );
    const edges = [...chain.matchAll(/(\w+)(?:\["[^"]*"\])? -[^>]*-> (\w+)/g)];
    const to = (from) => edges.filter((e) => e[1] === from).map((e) => e[2]);
    for (const [from, next] of [
      ['S3', 'S4'],
      ['S4', 'S5'],
      ['S5', 'S6'],
      ['S6', 'S7'],
      ['S7', 'S8'],
    ])
      assert.ok(to(from).includes(next), `no edge ${from} to ${next}`);
    assert.deepStrictEqual(to('D'), ['S3'], 'step 2 leads to more than step 3');
    assert.ok(to('S5').includes('S7'), 'no path skips step 6');
  });

  it('names a sliced feature by its slice-set title, also in --match', () => {
    const set = 'scripts/__tests__/fixtures/slice-set-valid.md';
    const [, title] = /^# Slice set: (.+)\n/.exec(read(set));
    const forecast = (name) =>
      spawnSync(
        process.execPath,
        [
          `${root}scripts/delivery-forecast.mjs`,
          ...EXAMPLE.slice(0, 4),
          ...['--slice-set', set, '--start', '2026-11-16'],
          ...['--match', `${name}:W0-2`],
        ],
        { cwd: root, encoding: 'utf8' }
      );
    const byFile = forecast('slice-set-valid');
    assert.strictEqual(byFile.status, df.EXIT_USAGE);
    assert.match(byFile.stderr, /no feature has that name/);
    assert.strictEqual(forecast(title).status, 0);
    holds(
      flat(guide()),
      [
        'A sliced feature is named by the title of its slice set, the first line `# Slice set: <title>`, not by the file name.',
      ],
      'the guide on feature names'
    );
  });

  it('holds the eight steps, the fixed sentences and the hand-over format', () => {
    const text = flat(guide());
    inOrder(
      STEPS.map((step, i) =>
        text.search(new RegExp(`\\| ${i + 1} +\\| ${step} `))
      ),
      'the steps of the guide'
    );
    holds(
      text,
      [
        df.PACE_NOTICE,
        df.COMPARE_NOTICE,
        df.FORECAST_NOTICE,
        ...COLUMNS.map((column) => `| \`${column}\``),
        'The tool never reads a tracker board. With `--history` it asks GitHub for merged pull requests through `gh`; that is its only network call.',
        `${MIN_TYPE_OVERLAP * 100}%`,
        `${MAX_CONTRIBUTOR_CHANGE * 100}% of the larger team`,
        `${MAX_NEW_SHARE * 100}% of the current contributors`,
        `${TRIALS.toLocaleString('en-US')} trials`,
        `Under ${MIN_SAMPLE} whole weeks`,
        `${MIN_WEEKS_TO_SIMULATE} whole weeks or more`,
      ],
      'the guide'
    );
  });

  it('keeps established practice apart from our own construction', () => {
    const text = guide();
    inOrder(
      [
        text.indexOf('\n### Established practice\n'),
        text.indexOf('\n### Our own construction\n'),
      ],
      'the two headings'
    );
    // The list of our own is the tool's line, one part a bullet.
    const from = text.indexOf('\n### Our own construction\n');
    const section = text.slice(from, text.indexOf('\n## ', from));
    const list = section.split('\n\n').find((part) => part.startsWith('- '));
    const parts = list
      .split(/\n- /)
      .map((item) => flat(item.replace(/^- /, '')).replace(/\.$/, ''))
      .map((item) => item[0].toLowerCase() + item.slice(1));
    assert.strictEqual(`Our own construction: ${parts.join('; ')}.`, df.OURS);
  });

  it('has three diagrams: the chain, the pace and the dates', () => {
    const titles = [...guide().matchAll(/\n### ([^\n]+)\n\n```mermaid\n/g)].map(
      (match) => match[1]
    );
    assert.deepStrictEqual(titles, [
      'Diagram 1: the chain',
      'Diagram 2: how the pace is worked out',
      'Diagram 3: how the dates are worked out',
    ]);
  });

  it('shows a worked example that is the output of a real run', () => {
    const text = guide();
    const run = spawnSync(
      process.execPath,
      [`${root}scripts/delivery-forecast.mjs`, ...EXAMPLE],
      { cwd: root, encoding: 'utf8' }
    );
    assert.strictEqual(run.status, 0, run.stderr);
    const found = text.includes(`\`\`\`text\n${run.stdout.trim()}\n\`\`\``);
    assert.ok(found, 'the worked example is not the output of the command');
    for (const arg of EXAMPLE.filter((arg) => !arg.startsWith('--')))
      assert.ok(flat(text).includes(arg), `the command lacks ${arg}`);
  });

  it('matches each feature of the example to past items of the same kind', () => {
    const [, ...rows] = read(EXAMPLE[1]).trim().split('\n');
    const titles = new Map(rows.map((row) => row.split(',').slice(0, 2)));
    const matches = EXAMPLE.filter((_, i) => EXAMPLE[i - 1] === '--match');
    for (const match of matches) {
      const [feature, ids] = match.split(':');
      for (const id of ids.split(','))
        assert.ok(
          titles.get(id)?.toLowerCase().startsWith(feature),
          `${feature}: ${id} is "${titles.get(id)}"`
        );
    }
  });

  it('reads the pace of the example in times, from the medians it prints', () => {
    const run = spawnSync(
      process.execPath,
      [`${root}scripts/delivery-forecast.mjs`, ...EXAMPLE],
      { cwd: root, encoding: 'utf8' }
    );
    const [, now, then] =
      /week: ([\d.]+) finished items a week now against ([\d.]+)/.exec(
        run.stdout
      );
    const times = (Number(now) / Number(then)).toFixed(1);
    holds(
      flat(guide()),
      [`That is about ${times} times as many items in a typical week.`],
      'the reading of the pace'
    );
  });

  it('keeps a quoted name on one line and says where the example file is', () => {
    assert.ok(
      guide()
        .split('\n')
        .some((line) => line.includes('"Ana" and "ana" are one person')),
      'the quoted names are split across lines'
    );
    holds(
      flat(guide()),
      ['the example file is in the toolbox clone only'],
      'the worked example'
    );
    // Step 3 of the skill has one rule for too little history, as the guide.
    const text = read(`.ai/skills/${NAME}.md`);
    const step3 = text.slice(
      text.indexOf('## Step 3'),
      text.indexOf('## Step 4')
    );
    const under = step3.match(/^- \*\*(Under 5|When there is no history)/gm);
    assert.deepStrictEqual(
      under,
      ['- **Under 5'],
      'two rules for under 5 weeks'
    );
  });

  it('is linked from the workflow list, the README and the dev-team guide', () => {
    holds(read('docs/workflows.md'), [`| **${NAME}**`], 'docs/workflows.md');
    holds(read('README.md'), [`\`/${NAME}\``, `docs/${NAME}.md`], 'README.md');
    holds(
      read('docs/using-the-dev-team.md'),
      [`(${NAME}.md)`],
      'docs/using-the-dev-team.md'
    );
  });
});
