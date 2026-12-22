import * as fs from 'fs/promises';
import * as path from 'path';
import { AlignmentService, AlignmentState } from '../alignment-service';

// Mock fs/promises
jest.mock('fs/promises');

describe('AlignmentService', () => {
  const mockProjectRoot = '/mock/project/root';
  let alignmentService: AlignmentService;

  beforeEach(() => {
    jest.clearAllMocks();
    alignmentService = new AlignmentService(mockProjectRoot);
  });

  describe('recordAlignment', () => {
    beforeEach(() => {
      jest.useFakeTimers();
      jest.setSystemTime(new Date('2023-01-01T00:00:00.000Z'));
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('should successfully record mission alignment', async () => {
      const agent = 'test-agent';
      const projectName = 'test-project';
      const expectedTlsDir = path.join(mockProjectRoot, '.tls');
      const expectedAlignmentFile = path.join(
        expectedTlsDir,
        'mission-alignment.json'
      );

      const expectedState: AlignmentState = {
        agent,
        projectName,
        timestamp: '2023-01-01T00:00:00.000Z',
        aligned: true,
      };

      const result = await alignmentService.recordAlignment(agent, projectName);

      expect(fs.mkdir).toHaveBeenCalledWith(expectedTlsDir, {
        recursive: true,
      });
      expect(fs.writeFile).toHaveBeenCalledWith(
        path.join(expectedTlsDir, '.gitignore'),
        '*\n',
        { flag: 'wx' }
      );
      expect(fs.writeFile).toHaveBeenCalledWith(
        expectedAlignmentFile,
        JSON.stringify(expectedState, null, 2),
        'utf-8'
      );
      expect(result).toBe(
        `✅ Mission Alignment Recorded for ${agent} in ${projectName}.\nCompliance token created at ${expectedAlignmentFile}`
      );
    });

    it('should handle errors properly when writing fails', async () => {
      const errorMessage = 'Disk full';
      (fs.writeFile as jest.Mock).mockRejectedValueOnce(
        new Error(errorMessage)
      );

      await expect(
        alignmentService.recordAlignment('agent', 'project')
      ).rejects.toThrow(`Failed to record mission alignment: ${errorMessage}`);
    });

    it('finds the project at call time, and writes nothing when it is not known', async () => {
      const found = new AlignmentService(async () => '/the/project');
      await found.recordAlignment('agent', 'project');
      expect(fs.mkdir).toHaveBeenCalledWith(path.join('/the/project', '.tls'), {
        recursive: true,
      });
      jest.clearAllMocks();
      const unknown = new AlignmentService(async () => undefined);
      await expect(unknown.recordAlignment('agent', 'project')).rejects.toThrow(
        'Failed to record mission alignment: the project folder is not known: the editor names more than one folder'
      );
      expect(fs.mkdir).not.toHaveBeenCalled();
      expect(fs.writeFile).not.toHaveBeenCalled();
    });

    it('should handle non-Error objects properly when writing fails', async () => {
      const errorMessage = 'Disk full string';
      (fs.writeFile as jest.Mock).mockRejectedValueOnce(errorMessage);

      await expect(
        alignmentService.recordAlignment('agent', 'project')
      ).rejects.toThrow(`Failed to record mission alignment: ${errorMessage}`);
    });
  });

  describe('getAlignmentState', () => {
    it('should successfully return alignment state when file exists', async () => {
      const expectedState: AlignmentState = {
        agent: 'test-agent',
        projectName: 'test-project',
        timestamp: '2023-01-01T00:00:00.000Z',
        aligned: true,
      };

      (fs.readFile as jest.Mock).mockResolvedValueOnce(
        JSON.stringify(expectedState)
      );

      const result = await alignmentService.getAlignmentState();

      const expectedAlignmentFile = path.join(
        mockProjectRoot,
        '.tls',
        'mission-alignment.json'
      );
      expect(fs.readFile).toHaveBeenCalledWith(expectedAlignmentFile, 'utf-8');
      expect(result).toEqual(expectedState);
    });

    it('should return null when reading file throws an error', async () => {
      (fs.readFile as jest.Mock).mockRejectedValueOnce(
        new Error('File not found')
      );

      const result = await alignmentService.getAlignmentState();

      expect(result).toBeNull();
    });
  });
});
