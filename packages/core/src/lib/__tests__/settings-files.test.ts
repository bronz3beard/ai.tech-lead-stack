/** @jest-environment node */
import { mkdir, mkdtemp, rm, writeFile } from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { NO_TOOLBOX_FOLDER, loadSettingsFiles } from '../settings-files';

// Jest's process.env is its own copy: os.homedir() would read the real HOME.
jest.mock('os', () => ({ ...jest.requireActual('os'), homedir: jest.fn() }));

describe('loadSettingsFiles', () => {
  const NAMES = [
    'toString',
    'constructor',
    'hasOwnProperty',
    'SETTINGS_TEST_X',
  ];
  const SET_HERE = ['SETTINGS_TEST_HOME', 'TECH_LEAD_STACK_ROOT', 'REPO_ROOT'];
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), 'settings-files-'));
    jest.mocked(os.homedir).mockReturnValue(dir);
    await mkdir(path.join(dir, '.tech-lead-stack'));
    await writeFile(
      path.join(dir, '.tech-lead-stack', '.env'),
      'SETTINGS_TEST_HOME=home'
    );
  });
  // A toolbox folder: what a clone has at its top.
  const toolbox = async (folder: string) => {
    await mkdir(path.join(folder, '.ai', 'skills'), { recursive: true });
    await mkdir(path.join(folder, '.agents', 'workflows'), { recursive: true });
  };
  afterEach(async () => {
    [...NAMES, ...SET_HERE].forEach((name) => delete process.env[name]);
    await rm(dir, { recursive: true, force: true });
  });

  it('loads a setting whatever its name, and never replaces one that is set', async () => {
    process.env.SETTINGS_TEST_X = '';
    const text = NAMES.map((name) => `${name}=from-file`).join('\n');
    await writeFile(path.join(dir, '.env'), text);
    await toolbox(dir);

    await loadSettingsFiles(path.join(dir, 'packages', 'core'));

    expect(NAMES.map((name) => process.env[name])).toEqual([
      'from-file',
      'from-file',
      'from-file',
      '',
    ]);
  });

  // The project a program is started in, or a folder REPO_ROOT names, may look
  // like a toolbox folder; only the module's own folder or
  // TECH_LEAD_STACK_ROOT counts.
  it.each([
    ['no toolbox folder above the module', {}, undefined],
    ['REPO_ROOT names one', { REPO_ROOT: 'project' }, undefined],
    [
      'TECH_LEAD_STACK_ROOT names one',
      { TECH_LEAD_STACK_ROOT: 'project' },
      'project',
    ],
  ])('with %s', async (_, names: Record<string, string>, expected) => {
    const project = path.join(dir, 'project');
    await toolbox(project);
    await writeFile(path.join(project, '.env'), 'SETTINGS_TEST_X=project');
    for (const [name, folder] of Object.entries(names))
      process.env[name] = path.join(dir, folder);
    const said = jest.spyOn(console, 'error').mockImplementation(() => {});

    await loadSettingsFiles(path.join(dir, 'module'));

    expect(process.env.SETTINGS_TEST_X).toBe(expected);
    expect(process.env.SETTINGS_TEST_HOME).toBe('home');
    expect(said.mock.calls).toEqual(expected ? [] : [[NO_TOOLBOX_FOLDER]]);
    said.mockRestore();
  });

  // A TECH_LEAD_STACK_ROOT that cannot be used is ignored and said, never
  // resolved against the working directory (the user's project).
  const FIX = 'Set it to the full path of your toolbox clone, or remove it.';
  const NONE =
    'No toolbox folder was found next to this program either: settings are read only from the environment and ~/.tech-lead-stack/.env.';
  const NEXT =
    'Settings are read from the toolbox folder next to this program.';
  it.each([
    ['a relative path', 'project', false, 'it is not a full path', NONE],
    ['a missing folder', '/no/such/folder', false, 'no folder is there', NONE],
    ['a file', 'project/.env', true, 'it is a file, not a folder', NEXT],
  ])(
    'ignores a TECH_LEAD_STACK_ROOT that is %s and says why',
    async (_, named, moduleInToolbox, why, then) => {
      const project = path.join(dir, 'project');
      await toolbox(project);
      await writeFile(path.join(project, '.env'), 'SETTINGS_TEST_X=project');
      if (moduleInToolbox) await toolbox(dir);
      process.env.TECH_LEAD_STACK_ROOT = named.startsWith('project/')
        ? path.join(dir, named)
        : named;
      const started = process.cwd();
      process.chdir(dir); // where a relative path would point
      const said = jest.spyOn(console, 'error').mockImplementation(() => {});

      await loadSettingsFiles(path.join(dir, 'module')).finally(() =>
        process.chdir(started)
      );

      expect(process.env.SETTINGS_TEST_X).toBeUndefined();
      expect(said.mock.calls).toEqual([
        [`TECH_LEAD_STACK_ROOT is ignored: ${why}. ${then} ${FIX}`],
      ]);
      said.mockRestore();
    }
  );
});
