import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { AlignmentService, AlignmentState } from '../alignment-service';

describe('AlignmentService', () => {
  let tmp: string;
  let root: string;
  const recordOf = (dir: string) =>
    path.join(dir, '.tls', 'mission-alignment.json');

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

    it('names the failure when the record cannot be written', async () => {
      const file = path.join(tmp, 'not-a-folder');
      fs.writeFileSync(file, '');
      await expect(
        new AlignmentService(file).recordAlignment('agent', 'project')
      ).rejects.toThrow(/^Failed to record mission alignment: .*ENOTDIR/);
    });

    it('finds the project at call time, and writes nothing when it is not known', async () => {
      await new AlignmentService(async () => root).recordAlignment('a', 'p');
      expect(fs.existsSync(recordOf(root))).toBe(true);

      const unknown = new AlignmentService(async () => undefined);
      await expect(unknown.recordAlignment('agent', 'project')).rejects.toThrow(
        'Failed to record mission alignment: the project folder is not known: the editor names more than one folder'
      );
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
