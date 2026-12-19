/** @jest-environment node */
import * as path from 'path';
import { SkillHandlers } from '../handlers/skills';
import type { FileSystemService } from '../../lib/skills/fs-service';
import type { KiService } from '../../lib/ki/ki-service';
import type { Telemetry } from '../telemetry';

const REPO_ROOT = path.resolve(__dirname, '../../../../..');

/**
 * LR3 (retro plan R5e): on a small local model, list_skills still offers retro.
 * The handler reads the real generated `.ai/agent-surfaces.json`.
 */
describe('retro on a small local model', () => {
  const saved = process.env.LOCAL_MODEL_CLASS;
  afterEach(() => {
    if (saved === undefined) delete process.env.LOCAL_MODEL_CLASS;
    else process.env.LOCAL_MODEL_CLASS = saved;
  });

  it('list_skills lists retro with LOCAL_MODEL_CLASS=small', async () => {
    process.env.LOCAL_MODEL_CLASS = 'small';
    const fsService = {
      getRepoRoot: () => REPO_ROOT,
      getSearchDirs: () => ['.ai/skills'],
    } as unknown as FileSystemService;
    const handlers = new SkillHandlers(
      fsService,
      {} as Telemetry,
      {} as KiService
    );
    const { content } = await handlers.handleListSkills();
    expect(content[0].text).toMatch(
      /^- retro \[modes: read-only, write, mcp\]/m
    );
  });
});
