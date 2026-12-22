import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { AlignmentService, AlignmentState } from '../alignment-service';

describe('AlignmentService', () => {
  let tmp: string;
  let root: string;
  const recordOf = (dir: string) =>
    path.join(dir, '.tls', 'mission-alignment.json');
  const notAFolder = (dir: string) =>
    `Failed to record mission alignment: ${path.join(dir, '.tls')} is a link or a file, not a folder: remove or rename it, then try again`;

  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'alignment-'));
    root = path.join(tmp, 'project');
    fs.mkdirSync(root);
  });

  afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

  describe('recordAlignment', () => {
    beforeEach(() => {
      jest.useFakeTimers();
      jest.setSystemTime(new Date('2023-01-01T00:00:00.000Z'));
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('writes the record and .tls/.gitignore in the project', async () => {
      const result = await new AlignmentService(root).recordAlignment(
        'test-agent',
        'test-project'
      );

      const expected: AlignmentState = {
        agent: 'test-agent',
        projectName: 'test-project',
        timestamp: '2023-01-01T00:00:00.000Z',
        aligned: true,
      };
      expect(JSON.parse(fs.readFileSync(recordOf(root), 'utf8'))).toEqual(
        expected
      );
      expect(
        fs.readFileSync(path.join(root, '.tls', '.gitignore'), 'utf8')
      ).toBe('*\n');
      expect(result).toBe(
        `✅ Mission Alignment Recorded for test-agent in test-project.\nCompliance token created at ${recordOf(root)}`
      );
    });

    it('replaces a link at the record instead of writing through it', async () => {
      const victim = path.join(tmp, 'victim.txt');
      fs.writeFileSync(victim, 'keep me');
      fs.mkdirSync(path.join(root, '.tls'));
      fs.symlinkSync(victim, recordOf(root));

      await new AlignmentService(root).recordAlignment('agent', 'project');

      expect(fs.readFileSync(victim, 'utf8')).toBe('keep me');
      expect(fs.lstatSync(recordOf(root)).isSymbolicLink()).toBe(false);
    });

    it('refuses a .tls that is a link to another folder', async () => {
      const elsewhere = path.join(tmp, 'elsewhere');
      fs.mkdirSync(elsewhere);
      fs.symlinkSync(elsewhere, path.join(root, '.tls'));

      await expect(
        new AlignmentService(root).recordAlignment('agent', 'project')
      ).rejects.toThrow(notAFolder(root));
      expect(fs.readdirSync(elsewhere)).toEqual([]);
    });

    it('refuses a .tls that is a file, with the same plain message', async () => {
      fs.writeFileSync(path.join(root, '.tls'), 'a file');

      await expect(
        new AlignmentService(root).recordAlignment('agent', 'project')
      ).rejects.toThrow(notAFolder(root));
    });

    it('names the failure when the project folder is a file', async () => {
      const file = path.join(tmp, 'not-a-folder');
      fs.writeFileSync(file, '');
      await expect(
        new AlignmentService(file).recordAlignment('agent', 'project')
      ).rejects.toThrow(
        new Error(
          `Failed to record mission alignment: the project folder ${file} does not exist or is not a folder; open the project folder in the editor (when the editor names no folder, start the server in the project folder instead), then try again`
        )
      );
    });

    it('finds the project at call time, and writes nothing when it is not known', async () => {
      await new AlignmentService(async () => root).recordAlignment('a', 'p');
      expect(fs.existsSync(recordOf(root))).toBe(true);

      const unknown = new AlignmentService(async () => undefined);
      await expect(unknown.recordAlignment('agent', 'project')).rejects.toThrow(
        'Failed to record mission alignment: the project folder is not known: the editor names more than one folder; open only the project folder in the editor, then try again'
      );
    });

    // Like knowledge items, which carry no project tag there: neither folder
    // is a project, and the toolbox clone is shared by every linked project.
    const openIt =
      'open the project folder in the editor (when the editor names no folder, start the server in the project folder instead), then try again';

    it('refuses the home folder, and writes nothing', async () => {
      await expect(
        new AlignmentService(root, { home: root }).recordAlignment(
          'agent',
          'project'
        )
      ).rejects.toThrow(
        `Failed to record mission alignment: the project folder would be your home folder; ${openIt}`
      );
      expect(fs.existsSync(path.join(root, '.tls'))).toBe(false);
    });

    it('refuses the toolbox clone, and writes nothing', async () => {
      await expect(
        new AlignmentService(root, { toolbox: root }).recordAlignment(
          'agent',
          'project'
        )
      ).rejects.toThrow(
        `Failed to record mission alignment: the project folder would be the toolbox clone, which every linked project shares; ${openIt}`
      );
      expect(fs.existsSync(path.join(root, '.tls'))).toBe(false);
    });

    // Compared as real paths: a link or another spelling of the same folder.
    it('refuses the home folder reached through a link', async () => {
      const link = path.join(tmp, 'home-link');
      fs.symlinkSync(root, link);
      await expect(
        new AlignmentService(link, { home: root }).recordAlignment('a', 'p')
      ).rejects.toThrow('the project folder would be your home folder');
      expect(fs.existsSync(path.join(root, '.tls'))).toBe(false);
    });

    const upper = () => path.join(tmp, 'PROJECT');
    const caseBlind = () => fs.existsSync(upper());
    it('refuses the home folder spelled in another case, where case does not count', async () => {
      if (!caseBlind()) return; // a case-sensitive file system: nothing to test
      await expect(
        new AlignmentService(upper(), { home: root }).recordAlignment('a', 'p')
      ).rejects.toThrow('the project folder would be your home folder');
    });

    it('says a project folder that does not exist is missing', async () => {
      const gone = path.join(tmp, 'gone');
      await expect(
        new AlignmentService(gone).recordAlignment('a', 'p')
      ).rejects.toThrow(
        new Error(
          `Failed to record mission alignment: the project folder ${gone} does not exist or is not a folder; ${openIt}`
        )
      );
      expect(fs.existsSync(gone)).toBe(false);
    });

    it('refuses a folder inside the toolbox clone, and writes nothing', async () => {
      const docs = path.join(root, 'docs');
      fs.mkdirSync(docs);
      await expect(
        new AlignmentService(docs, { toolbox: root }).recordAlignment('a', 'p')
      ).rejects.toThrow(
        `Failed to record mission alignment: the project folder would be inside the toolbox clone, which every linked project shares; ${openIt}`
      );
      expect(fs.existsSync(path.join(docs, '.tls'))).toBe(false);
    });
  });

  describe('getAlignmentState', () => {
    it('returns the recorded state', async () => {
      const service = new AlignmentService(root);
      await service.recordAlignment('test-agent', 'test-project');

      expect(await service.getAlignmentState()).toMatchObject({
        agent: 'test-agent',
        projectName: 'test-project',
        aligned: true,
      });
    });

    it('returns null when there is no record', async () => {
      expect(await new AlignmentService(root).getAlignmentState()).toBeNull();
    });
  });
});
