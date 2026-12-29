/**
 * `tech-lead-stack init`: connects the toolbox to every editor on this
 * computer and creates the settings file. It shows the full plan and asks
 * once before changing anything; `--yes` accepts the recommended choices
 * (for AI assistants and scripts), `--dry-run` only shows the plan.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline/promises';
import { Writable } from 'node:stream';
import { isDeepStrictEqual } from 'node:util';

import {
  PACKS,
  packsOf,
  packsToSave,
  readManifest,
  sourceOf,
  writeManifest,
} from '../install/copies.mjs';
import {
  hookEditorFacts,
  hooksOnlyNames,
  installHooks,
} from '../install/editors/index.mjs';
import { waitForLock } from '../install/lock.mjs';
import { repoRoot } from '../mcp-server/config.js';
import { readEditors } from './editor-config.js';
import { cloneEntry, describeEntry } from './mcp-entry.js';
import { removeServer, serverIn, setServer } from './editor-write.js';
import {
  type AskedChoices,
  choicesToSave,
  decideChoices,
  recordedChoices,
} from './init-choices.js';
import { findToolboxEntries } from './doctor-checks.js';
import { noProjectNote, planSurfaces, projectDirOf } from './init-surfaces.js';
import {
  type EditorChange,
  type EditorState,
  describeChange,
  describeHooks,
  editorNames,
  planEditors,
  planHooks,
  toolboxServer,
} from './init-plan.js';
import {
  SETTINGS_TEMPLATE,
  SETTING_QUESTIONS,
  assignedNames,
  folderIsFile,
  folderIsFileSaid,
  withSettings,
} from './settings-file.js';

const SETTINGS_FILE = path.join(os.homedir(), '.tech-lead-stack', '.env');

interface InitOptions {
  yes: boolean;
  dryRun: boolean;
  /** --ide, --behind-gateway and --rtk, or their opposites. */
  asked: AskedChoices;
  project: boolean;
  usageLog: boolean;
  /** Packs named by --design, --pm and --hr. Developer needs no flag. */
  packs: string[];
}

const PACK_LABELS: Record<string, string> = {
  developer: 'Developer',
  design: 'Design and UI',
  pm: 'Product managers',
  hr: 'Recruiting',
};

/** What is installed already, plus what this run's flags add. */
const packsWith = (record: { packs?: unknown }, added: string[]): string[] =>
  packsOf({ packs: [...packsOf(record), ...added] });

function parseArgs(args: string[]): InitOptions {
  const value = (flag: string) => {
    const i = args.indexOf(flag);
    return i >= 0 ? args[i + 1] : undefined;
  };
  /** true or false as the flag says; undefined when neither was given. */
  const chosen = (name: string) =>
    args.includes(`--no-${name}`)
      ? false
      : args.includes(`--${name}`) || undefined;
  const ide = value('--ide');
  const gateway = chosen('behind-gateway');
  return {
    yes: args.includes('--yes') || args.includes('-y'),
    dryRun: args.includes('--dry-run'),
    asked: {
      editors:
        ide && ide !== 'auto'
          ? ide.split(',').map((s) => s.trim())
          : ide === 'auto'
            ? ide
            : undefined,
      behindGateway: gateway ? { passesPrompts: false } : gateway,
      rtk: chosen('rtk'),
    },
    project: !args.includes('--no-project'),
    usageLog: args.includes('--usage-log'),
    packs: PACKS.filter((p) => p !== 'developer' && args.includes(`--${p}`)),
  };
}

/** Terminal questions. Secret answers are not shown while typed. */
function createPrompt() {
  let muted = false;
  const output = new Writable({
    write(chunk, encoding, done) {
      if (!muted) process.stdout.write(chunk, encoding);
      done();
    },
  });
  const rl = readline.createInterface({
    input: process.stdin,
    output,
    terminal: true,
  });
  return {
    async ask(question: string, { secret = false } = {}) {
      process.stdout.write(`${question}: `);
      muted = secret;
      const answer = await rl.question('');
      muted = false;
      if (secret) process.stdout.write('\n');
      return answer.trim();
    },
    close: () => rl.close(),
  };
}

async function applyChange(change: EditorChange): Promise<void> {
  const { target } = change;
  if (change.action === 'keep') return;
  if (change.action === 'add') {
    await setServer({
      target,
      name: change.name,
      server: { ...change.server },
    });
    return;
  }
  if (change.action === 'rename') {
    // Added before the old one goes, so a failure leaves a working entry.
    await setServer({
      target,
      name: change.to,
      server: serverIn(target, change.from),
    });
    await removeServer({ target, name: change.from });
    return;
  }
  if (change.action === 'prompts-entry') {
    await setServer({ target, name: change.name, server: change.server });
    return;
  }
  if (change.action === 'use-clone') {
    for (const entry of change.servers) await setServer({ target, ...entry });
    if (change.prompts) await setServer({ target, ...change.prompts });
    return;
  }
  await setServer({ target, ...change.prompts });
}

async function askSettings(prompt: ReturnType<typeof createPrompt>) {
  let text: string;
  try {
    text = fs.readFileSync(SETTINGS_FILE, 'utf8');
  } catch (err) {
    // A file that is there but cannot be read (a folder, no permission): the
    // answers could not be saved, so none is asked for. Never a stack trace.
    console.log(
      `  ✗ Settings file: ${SETTINGS_FILE} could not be read (${why(err)}). The optional extras are skipped. Make it a plain file you can read, or remove it, then run init again.`
    );
    return;
  }
  const already = assignedNames(text);
  const answers: Record<string, string> = {};
  for (const q of SETTING_QUESTIONS) {
    if (already.has(q.name) || process.env[q.name]) continue;
    for (;;) {
      const answer = await prompt.ask(q.question, { secret: q.secret });
      if (!answer) break;
      const parsed = q.schema.safeParse(answer);
      if (parsed.success) {
        answers[q.name] = answer;
        break;
      }
      console.log(
        `  ${parsed.error.issues[0].message} Try again, or press Enter to skip.`
      );
    }
  }
  if (Object.keys(answers).length > 0) {
    fs.writeFileSync(SETTINGS_FILE, withSettings(text, answers), {
      mode: 0o600,
    });
    console.log(
      `  Saved to ${SETTINGS_FILE}: ${Object.keys(answers).join(', ')}`
    );
  }
}

/** `--usage-log`: sets TLS_USAGE_LOG="1", unless the file already sets it. */
function turnOnUsageLog(): boolean {
  try {
    const text = fs.readFileSync(SETTINGS_FILE, 'utf8');
    const next = withSettings(text, { TLS_USAGE_LOG: '1' });
    if (next === text) {
      console.log(
        `  · Local usage log: TLS_USAGE_LOG is already set in ${SETTINGS_FILE}; left as it is.`
      );
      return true;
    }
    fs.writeFileSync(SETTINGS_FILE, next, { mode: 0o600 });
    console.log(`  ✓ Local usage log: on (TLS_USAGE_LOG="1")`);
    return true;
  } catch (err) {
    console.log(
      `  ✗ Local usage log: ${SETTINGS_FILE} could not be changed (${why(err)}).`
    );
    return false;
  }
}

/** An error's code, or its message when it has none. */
const why = (err: unknown) =>
  (err as NodeJS.ErrnoException).code ?? (err as Error).message;

/**
 * What is at the settings path: nothing ('missing'), a link into a folder that
 * is not there ('blocked': nothing to read, nowhere to write), or something
 * ('there'). existsSync is false for a link to itself (ELOOP) too, and writing
 * there would end in a stack trace.
 */
function settingsFileState(): 'missing' | 'blocked' | 'there' {
  try {
    fs.statSync(SETTINGS_FILE);
    return 'there';
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code !== 'ENOENT' && code !== 'ENOTDIR') return 'there';
  }
  try {
    const target = path.resolve(
      path.dirname(SETTINGS_FILE),
      fs.readlinkSync(SETTINGS_FILE)
    );
    return fs.existsSync(path.dirname(target)) ? 'missing' : 'blocked';
  } catch {
    return 'missing'; // not a link
  }
}

function createSettingsFile(): boolean {
  try {
    fs.mkdirSync(path.dirname(SETTINGS_FILE), { recursive: true, mode: 0o700 });
    fs.writeFileSync(SETTINGS_FILE, SETTINGS_TEMPLATE, { mode: 0o600 });
    console.log(`  ✓ Settings file: ${SETTINGS_FILE}`);
    return true;
  } catch (err) {
    console.log(
      `  ✗ Settings file: ${SETTINGS_FILE} could not be created (${why(err)}). Make ${path.dirname(SETTINGS_FILE)} writable, or fix the link, then run init again.`
    );
    return false;
  }
}

/**
 * The install the record names: the one whose MCP server keeps the editor files
 * and the read guard current, and whose skill sources the guard refuses. That
 * is the one init runs from; but init from npm never replaces a clone, so while
 * an editor still starts the recorded clone, or a gateway may (init cannot see
 * inside it), it stays.
 */
async function sourceAfter({
  editors,
  behindGateway,
  recorded,
}: {
  editors: EditorState[];
  behindGateway: boolean;
  recorded: { kind?: unknown; root?: unknown } | null;
}) {
  const now = await sourceOf(repoRoot);
  const cloneInUse =
    now.kind === 'npm' &&
    recorded?.kind === 'clone' &&
    fs.existsSync(String(recorded.root)) &&
    (behindGateway ||
      editors.some(
        (e) =>
          e.config.state === 'read' &&
          findToolboxEntries(e.config.config).some((t) => t.from === 'folder')
      ));
  return cloneInUse ? recorded : now;
}

export async function runInit({
  args,
  version,
}: {
  args: string[];
  version: string;
}): Promise<number> {
  if (args.some((a) => a === '--gateway' || a.startsWith('--gateway='))) {
    console.error(
      '`--gateway` was replaced by `--behind-gateway` (see docs/mcp-proxy-setup.md).'
    );
    return 2;
  }
  if (args.includes('--domains')) {
    // install.sh still reads it for one release; init never took it, and
    // ignoring it would install other packs than the ones asked for.
    console.error('--domains was replaced by --design, --pm and --hr.');
    return 2;
  }
  const options = parseArgs(args);
  if (process.platform === 'win32') {
    console.error(
      'On Windows, run this inside WSL: https://learn.microsoft.com/windows/wsl/install'
    );
    return 1;
  }
  const fileFolder = folderIsFile(SETTINGS_FILE);
  if (fileFolder) {
    console.error(folderIsFileSaid(fileFolder, 'init'));
    return 1;
  }

  const editors = readEditors();
  const names = editorNames(editors, hooksOnlyNames);
  const { asked } = options;
  if (asked.editors && asked.editors !== 'auto') {
    const unknown = asked.editors.filter((e) => !names.includes(e));
    if (unknown.length > 0) {
      console.error(
        `Unknown editor "${unknown.join('", "')}". Choose from: ${names.join(', ')}`
      );
      return 2;
    }
  }

  const clone = cloneEntry();
  const server = toolboxServer({ version, cloneEntry: clone });
  const manifest = readManifest();
  const recorded = recordedChoices(manifest);
  if (asked.behindGateway) {
    // Without an answer (--yes, --dry-run): the earlier one, else "No", with
    // which the commands still work.
    let { passesPrompts } = recorded?.behindGateway || asked.behindGateway;
    console.log(`${describeEntry(server)}\n`);
    if (process.stdin.isTTY && !options.yes && !options.dryRun) {
      const question = createPrompt();
      const answer = await question.ask(
        'Does your gateway pass MCP prompts? [y/N]'
      );
      passesPrompts = /^y/i.test(answer);
      question.close();
    }
    asked.behindGateway = { passesPrompts };
  }
  const hookFacts = hookEditorFacts();
  const choices = decideChoices({
    asked,
    recorded,
    states: editors,
    guarded: hookFacts.filter((h) => h.present).map((h) => h.editor),
  });
  const changes = planEditors(editors, {
    editors: choices.editors,
    behindGateway: choices.behindGateway,
    server,
    fromClone: clone !== null,
  });
  const settingsState = settingsFileState();
  const needsSettingsFile = settingsState === 'missing';
  const hooks = planHooks(hookFacts, choices.editors);
  // A pack flag on a machine that is set up adds the pack and asks nothing.
  const adding = options.packs.length > 0 && manifest.version !== null;
  // Because it asks nothing, it also sets up nothing else unless --yes says
  // so: a newly found editor, RTK and its hook, and the read guard wait for a
  // normal init.
  const packOnly = adding && !options.yes;
  const pending = changes.filter((c) => c.action !== 'keep');
  const toApply = packOnly ? [] : pending;
  const pendingHooks = hooks.filter((h) => h.adapter && !h.current);
  const hooksToApply = packOnly ? [] : pendingHooks;
  const packs = packsWith(manifest, options.packs);
  const packsChanged = packs.length !== packsOf(manifest).length;
  const projectDir = options.project ? projectDirOf(process.cwd()) : null;
  const planFor = (only: boolean) =>
    planSurfaces({
      changes: only ? changes.filter((c) => c.action === 'keep') : changes,
      root: repoRoot,
      projectDir,
      manifest,
      rtk: choices.rtk && !only,
      packs,
    });
  const { steps, notes } = planFor(packOnly);
  const waiting = packOnly
    ? pending.length +
      pendingHooks.length +
      planFor(false).steps.length -
      steps.length
    : 0;

  console.log(`Tech-Lead Stack setup (v${version})\n`);
  if (changes.length + hooks.length === 0) {
    console.log(
      'No supported editor found. Install one (Claude Code, Cursor, Continue, Gemini, Cline or Claude Desktop), then run this again.'
    );
  }
  for (const change of packOnly ? [] : changes)
    console.log(`  • ${describeChange(change)}`);
  for (const hook of packOnly ? [] : hooks)
    console.log(`  • ${describeHooks(hook)}`);
  for (const step of steps) console.log(`  • ${step.describe}`);
  console.log(`  • Packs: ${packs.map((p) => PACK_LABELS[p]).join(', ')}`);
  if (needsSettingsFile)
    console.log(
      `  • Create your settings file: ${SETTINGS_FILE} (private to you)`
    );
  if (settingsState === 'blocked')
    console.log(
      `  · Settings file: ${SETTINGS_FILE} is a link into a folder that does not exist. Create that folder, or remove the link, then run init again.`
    );
  if (options.usageLog)
    console.log(
      '  • Turn on the local usage log: one line per skill you use, kept only on this computer'
    );
  for (const note of notes) console.log(`  · ${note}`);
  if (options.project && !projectDir)
    console.log(`  · ${noProjectNote(process.cwd())}`);
  for (const line of packOnly ? [] : choices.kept) console.log(`  · ${line}`);
  if (waiting > 0)
    console.log(
      '  · This run only adds the pack. Other setup changes (a new editor, RTK, the read guard) wait for a normal `init`.'
    );

  if (options.dryRun) {
    console.log('\nDry run: nothing was changed.');
    return 0;
  }

  const interactive = process.stdin.isTTY && !options.yes && !adding;
  if (!options.yes && !adding && !process.stdin.isTTY) {
    console.error(
      '\nThis needs answers from you. Run it in a terminal, or add --yes to accept the recommended choices.'
    );
    return 2;
  }
  const prompt = interactive ? createPrompt() : null;
  try {
    if (
      prompt &&
      (toApply.length + hooksToApply.length + steps.length > 0 ||
        needsSettingsFile)
    ) {
      const answer = await prompt.ask('\nMake these changes? [Y/n]');
      if (/^n/i.test(answer)) {
        console.log('Nothing was changed.');
        return 0;
      }
    }

    let failed = 0;
    for (const change of toApply) {
      try {
        await applyChange(change);
        console.log(`  ✓ ${change.target.label}`);
      } catch (err) {
        failed += 1;
        console.log(`  ✗ ${change.target.label}: ${(err as Error).message}`);
      }
    }
    for (const hook of hooksToApply) {
      try {
        const backup = await installHooks(hook.editor);
        const kept = backup ? ` (your settings as they were: ${backup})` : '';
        console.log(`  ✓ ${hook.label}: read guard${kept}`);
      } catch (err) {
        failed += 1;
        console.log(`  ✗ ${hook.label}: ${(err as Error).message}`);
      }
    }
    // The same lock as the refresh the MCP server runs at start, so this run
    // and a session starting meanwhile never write the same files at once.
    // A first init always leaves its record, so a later `init --pm` knows
    // this machine is set up.
    const recordOnly = steps.length === 0 && !packsChanged;
    const next = {
      source: await sourceAfter({
        editors,
        behindGateway: choices.behindGateway !== null,
        recorded: manifest.source,
      }),
      // A run that only adds a pack sets up nothing its flags would limit.
      choices: packOnly
        ? recorded
        : choicesToSave({ asked, recorded, fromClone: clone !== null }),
    };
    const recordChanged =
      manifest.version === null ||
      !isDeepStrictEqual(next, { source: manifest.source, choices: recorded });
    const lock =
      !recordOnly || recordChanged
        ? await waitForLock({
            onWait: () =>
              console.log(
                '  … waiting for another tech-lead-stack process to finish updating editor files'
              ),
          }).catch((err: unknown) => {
            // Only the record was to be written: say so and go on (the
            // settings file line below names the folder that is not writable).
            if (!recordOnly) throw err;
            failed += 1;
            console.log(
              `  ✗ Install record: could not be written (${why(err)})`
            );
            return null;
          })
        : null;
    try {
      // A session may have refreshed the record while you were answering.
      if (lock) Object.assign(manifest, readManifest());
      for (const step of steps) {
        try {
          console.log(`  ✓ ${step.label}: ${await step.apply()}`);
        } catch (err) {
          failed += 1;
          console.log(`  ✗ ${step.describe}: ${(err as Error).message}`);
        }
      }
      if (lock && (await lock.verify()))
        writeManifest({
          ...manifest,
          version,
          // "Nothing selected" for a record with no files; a record from
          // init <= 2.1.0 keeps null, which the refresh takes over.
          surfaces:
            manifest.surfaces ??
            (Object.keys(manifest.files).length === 0 ? [] : null),
          packs: packsToSave(manifest, options.packs),
          ...next,
        });
      else if (lock) {
        failed += 1;
        console.log('  ✗ Install record: lost the lock; run init again');
      }
    } finally {
      await lock?.release();
    }
    // The optional extras are saved to the file: asked only when it is there.
    const settingsThere =
      settingsState === 'there' || (needsSettingsFile && createSettingsFile());
    if (!settingsThere) failed += 1;
    if (options.usageLog && settingsThere && !turnOnUsageLog()) failed += 1;
    if (prompt && settingsThere) {
      console.log(
        '\nOptional extras. Press Enter to skip any of them; you can add them to the settings file later.'
      );
      await askSettings(prompt);
    }

    if (toApply.length > 0 || steps.length > 0)
      console.log(
        '\nRestart your editors (or reconnect MCP servers) to pick up the change.'
      );
    console.log('\nYour setup now:\n');
    const { collectChecks } = await import('./doctor.js');
    const { formatReport } = await import('./doctor-checks.js');
    console.log(formatReport(version, await collectChecks(version)));
    const installed = packsWith(readManifest(), []);
    const label = (p: string) => PACK_LABELS[p];
    console.log(`\nPacks installed: ${installed.map(label).join(', ')}.`);
    const missing = PACKS.filter((p: string) => !installed.includes(p));
    if (missing.length > 0)
      console.log(
        `Add a pack: ${missing.map((p: string) => `${label(p)} with \`init --${p}\``).join(', ')}.`
      );
    return failed > 0 ? 1 : 0;
  } finally {
    prompt?.close();
  }
}
