/**
 * @jest-environment node
 */
import matter from 'gray-matter';
import { KiService } from '../../ki/ki-service';
import { Handlers } from '../../../mcp-server/handlers';
import { Telemetry } from '../../../mcp-server/telemetry';
import { AlignmentService } from '../alignment-service';
import { FileSystemService } from '../fs-service';
import { findRepoRoot } from '../repo-root';
import { stripGuard, withGuard } from '../skill-guard';
import { readSources } from '../skill-pack';

const clone = findRepoRoot(__dirname);
jest.setTimeout(30_000);

describe('the tls-guard lines', () => {
  const source = '---\nname: ask\ncost: ~100 tokens\n---\n# Ask\n';

  it('sit inside the frontmatter, change no parsed value, and strip clean', () => {
    const guarded = withGuard(source, 'ask');
    expect(guarded.split('\n')[1]).toMatch(/^# tls-guard: STOP\./);
    expect(guarded).toContain('get_skills (skillName: ask)');
    expect(guarded).not.toMatch(/tls-guard:.*cost:/);
    expect(matter(guarded).data).toEqual(matter(source).data);
    expect(stripGuard(guarded)).toBe(source);
  });

  it('are rewritten when one is missing, edited or moved', () => {
    const guarded = withGuard(source, 'ask');
    expect(withGuard(guarded, 'ask')).toBe(guarded);
    expect(withGuard(guarded.replace('STOP', 'Please stop'), 'ask')).toBe(
      guarded
    );
    expect(withGuard(`${source}# tls-guard: extra\n`, 'ask')).toBe(guarded);
  });

  it('are written into a file with Windows line endings too', () => {
    const windows = source.replace(/\n/g, '\r\n');
    const guarded = withGuard(windows, 'ask');
    expect(guarded.split('\r\n')[1]).toMatch(/^# tls-guard: STOP\./);
    expect(guarded).not.toMatch(/[^\r]\n/);
    expect(withGuard(guarded, 'ask')).toBe(guarded);
    expect(stripGuard(guarded)).toBe(windows);
  });

  it('are in every skill source, and in nothing the server serves', async () => {
    const service = new FileSystemService(clone);
    const telemetry = new Telemetry();
    jest
      .spyOn(telemetry, 'withAnalytics')
      .mockImplementation(async (_s, _p, _m, _a, _c, fn) => fn());
    const handlers = new Handlers(
      service,
      telemetry,
      new AlignmentService(clone),
      new KiService()
    );
    const served = [
      ...(await readSources(clone)).map((s) => s.text),
      (await service.readSkill('ask'))?.content,
      (await handlers.handleGetSkill('get_skills', { skillName: 'ask' }))
        .content[0].text,
      (await handlers.handleListSkills()).content[0].text,
      JSON.stringify(await handlers.handleGetPrompt({ name: 'ask' })),
    ];
    const leaks = served.filter((text) => String(text).includes('tls-guard'));
    expect(`served text contains tls-guard: ${leaks.length}`).toMatch(/: 0$/);
  });
});
