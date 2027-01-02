/** @jest-environment node */
import * as fsp from 'fs/promises';
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import type { KiService } from 'knowledge-items';
import type { FileSystemService } from '../skills/fs-service';
import { Handlers } from '../../mcp-server/handlers';
import { SkillHandlers } from '../../mcp-server/handlers/skills';
import type { Telemetry } from '../../mcp-server/telemetry';
import { recordUsage, setUsageEditor, usageWritesSettled } from '../usage-log';

// Jest's process.env is its own copy: os.homedir() would read the real HOME.
// Until a test sets it, the temp folder: install-record builds a path from it
// when it loads.
jest.mock('os', () => {
  const actual = jest.requireActual('os');
  return { ...actual, homedir: jest.fn(() => actual.tmpdir()) };
});
jest.mock('fs/promises', () => {
  const actual = jest.requireActual('fs/promises');
  return { ...actual, rename: jest.fn(actual.rename) };
});

describe('the local usage log', () => {
  let home: string;
  const lines = async (file: string) =>
    (await readFile(file, 'utf8'))
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l));
  const use = {
    skill: 'plan',
    method: 'tools/call',
    outcome: 'loaded',
  } as const;
  const on = { TLS_USAGE_LOG: '1' };

  beforeEach(async () => {
    home = await mkdtemp(path.join(os.tmpdir(), 'usage-log-'));
    jest.mocked(os.homedir).mockReturnValue(home);
  });
  afterEach(async () => {
    jest.restoreAllMocks();
    await rm(home, { recursive: true, force: true });
  });

  it('writes nothing while TLS_USAGE_LOG is off', async () => {
    await recordUsage({ ...use, durationMs: 1 }, {});
    expect(await readdir(home)).toEqual([]);
  });

  it('writes one line to ~/.tech-lead-stack/usage.jsonl, or TLS_USAGE_LOG_FILE', async () => {
    const file = path.join(home, 'eval', 'run.jsonl');
    const entry = { ...use, durationMs: 1, project: 'p' };
    await recordUsage(entry, on);
    await recordUsage(entry, { ...on, TLS_USAGE_LOG_FILE: file });
    await recordUsage(entry, {
      ...on,
      TLS_USAGE_LOG_FILE: file,
      TLS_USAGE_LOG_PROJECT: '1',
    });
    const [line] = await lines(path.join(home, '.tech-lead-stack/usage.jsonl'));
    expect(line).toEqual({ ...use, durationMs: 1, time: expect.any(String) });
    expect((await lines(file)).map((l) => l.project)).toEqual([undefined, 'p']);
  });

  it('keeps a project name only when it looks like one', async () => {
    const file = path.join(home, 'names.jsonl');
    const env = { ...on, TLS_USAGE_LOG_FILE: file, TLS_USAGE_LOG_PROJECT: '1' };
    const names = [
      'my-app',
      '@team/web.v2',
      '/Users/you/secret',
      'a b',
      'x'.repeat(65),
    ];
    for (const project of names) {
      await recordUsage({ ...use, durationMs: 1, project }, env);
    }
    expect((await lines(file)).map((l) => l.project)).toEqual([
      'my-app',
      '@team/web.v2',
      '(unknown)',
      '(unknown)',
      '(unknown)',
    ]);
  });

  it('over 5 MB moves the log to usage.1.jsonl once, and ignores a log another server moved', async () => {
    const file = path.join(home, 'usage.jsonl');
    const full = 'x'.repeat(5 * 1024 * 1024 + 1);
    await writeFile(file, full);
    const said = jest.spyOn(console, 'error').mockImplementation(() => {});
    const env = { ...on, TLS_USAGE_LOG_FILE: file };
    const entry = { ...use, durationMs: 1 };
    await Promise.all([recordUsage(entry, env), recordUsage(entry, env)]);
    expect((await stat(path.join(home, 'usage.1.jsonl'))).size).toBe(
      full.length
    );
    expect(await lines(file)).toHaveLength(2);

    await writeFile(file, full);
    const gone = Object.assign(new Error('gone'), { code: 'ENOENT' });
    jest.mocked(fsp.rename).mockRejectedValueOnce(gone);
    await recordUsage(entry, env);
    expect(said).not.toHaveBeenCalled();
  });

  it('says on stderr when it cannot write, and never throws', async () => {
    const said = jest.spyOn(console, 'error').mockImplementation(() => {});
    await writeFile(path.join(home, 'a-file'), '');
    const file = path.join(home, 'a-file', 'u.jsonl');
    const entry = { ...use, durationMs: 1 };
    await recordUsage(entry, { ...on, TLS_USAGE_LOG_FILE: file });
    expect(said).toHaveBeenCalledWith(
      expect.stringMatching(/^\[tls\] usage log not written: /)
    );
  });

  it('records one entry per skill in a multi-skill tool call', async () => {
    const fsService = {
      readSkill: async (name: string) =>
        name === 'missing'
          ? null
          : {
              content: `# ${name}`,
              path: `${name}.md`,
              fromToolbox: true,
            },
      readMaintainerSkill: async () => null,
      loadGraph: async () => null,
      loadGraphForSkill: async () => ({
        nodes: [],
        edges: [],
        artifactFlow: [],
      }),
      findProjectRoot: async () => null,
      getRepoRoot: () => home,
    } as unknown as FileSystemService;
    const telemetry = {
      withAnalytics: (...args: unknown[]) => (args[5] as () => unknown)(),
    } as unknown as Telemetry;
    const handlers = new Handlers(
      fsService,
      telemetry,
      {} as never,
      {} as KiService
    );
    jest
      .spyOn(handlers, 'evaluateHooks')
      .mockImplementation(async (_tool, args) => ({
        allowed: true,
        found: {
          resolvedName: args.skillName as string,
          skill:
            args.skillName === 'missing'
              ? null
              : {
                  content: `# ${args.skillName}`,
                  fromToolbox: true,
                },
        },
      }));
    jest.spyOn(console, 'error').mockImplementation(() => {});
    setUsageEditor('my-editor');
    process.env.TLS_USAGE_LOG = '1';
    try {
      await handlers.handleGetSkills({
        names: ['first', 'missing', 'second'],
        projectName: 'demo',
        model: 'secret-model',
        agent: 'secret-agent',
      });
      await usageWritesSettled();
    } finally {
      delete process.env.TLS_USAGE_LOG;
    }

    const written = await lines(
      path.join(home, '.tech-lead-stack/usage.jsonl')
    );
    expect(
      written.map((entry) => [entry.skill, entry.method, entry.outcome])
    ).toEqual([
      ['first', 'tools/call', 'loaded'],
      ['missing', 'tools/call', 'not-found'],
      ['second', 'tools/call', 'loaded'],
    ]);
    expect(JSON.stringify(written)).not.toContain('secret-model');
    expect(JSON.stringify(written)).not.toContain('secret-agent');
  });

  it('records each skill load with its method and the editor, never its arguments', async () => {
    const fsService = {
      readSkill: async (name: string) =>
        name === 'plan' ? { content: '# plan', path: 'plan.md' } : null,
      readMaintainerSkill: async () => null,
      loadGraph: async () => null,
      loadGraphForSkill: async () => null,
      findProjectRoot: async () => null,
      getRepoRoot: () => home, // no surface index there: it says so on stderr
    } as unknown as FileSystemService;
    const telemetry = {
      withAnalytics: (...a: unknown[]) => (a[5] as () => unknown)(),
    } as unknown as Telemetry;
    const skills = new SkillHandlers(fsService, telemetry, {} as KiService);
    jest.spyOn(console, 'error').mockImplementation(() => {});
    setUsageEditor('my-editor');
    process.env.TLS_USAGE_LOG = '1';
    try {
      await skills.handleGetSkill('get_skills', {
        skillName: 'plan',
        model: 'secret-m',
      });
      await skills.handleGetSkill(
        'get_skill',
        { skillName: 'plan' },
        { mcpMethod: 'prompts/get' }
      );
      await skills.handleGetSkill('get_skills', { skillName: 'nope' });
      // An agent can send any text as a name: only a skill-like name is kept.
      for (const skillName of ['x'.repeat(65), 'Use token sk-odd please']) {
        await skills.handleGetSkill('get_skills', { skillName });
      }
      await usageWritesSettled();
    } finally {
      delete process.env.TLS_USAGE_LOG;
    }
    const written = await lines(
      path.join(home, '.tech-lead-stack/usage.jsonl')
    );
    expect(
      written.map((l) => [l.skill, l.method, l.outcome, l.editor])
    ).toEqual([
      ['plan', 'tools/call', 'loaded', 'my-editor'],
      ['plan', 'prompts/get', 'loaded', 'my-editor'],
      ['nope', 'tools/call', 'not-found', 'my-editor'],
      ['(unknown)', 'tools/call', 'not-found', 'my-editor'],
      ['(unknown)', 'tools/call', 'not-found', 'my-editor'],
    ]);
    expect(JSON.stringify(written)).not.toContain('secret-m');
    expect(JSON.stringify(written)).not.toContain('sk-odd');
  });
});
