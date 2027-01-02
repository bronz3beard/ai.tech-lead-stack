import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import {
  readGetSkillArgs,
  validateGetSkillsToolCall,
} from '../handlers/get-skill-args';

const request = (args: Record<string, unknown>) =>
  ({
    method: 'tools/call',
    params: { name: 'get_skills', arguments: args },
  }) as const;

describe('get_skills arguments', () => {
  it('keeps every requested name in order and sanitizes each file name', () => {
    expect(
      readGetSkillArgs({
        names: ['ask', '../skills/code-review-checklist.md', 'ask.md'],
      })
    ).toMatchObject({
      files: ['ask', 'code-review-checklist', 'ask'],
      file: 'ask',
    });
  });

  it.each([
    [{ skillName: 'ask' }, ['ask']],
    [{ name: 'ask' }, ['ask']],
    [{ names: 'ask' }, ['ask']],
    [{ skillNames: ['ask', 'planning-expert'] }, ['ask', 'planning-expert']],
  ])('accepts the established name forms: %j', (args, files) => {
    expect(readGetSkillArgs(args)).toMatchObject({ files });
  });

  it('keeps the established precedence when aliases disagree', () => {
    expect(
      readGetSkillArgs({
        skillName: 'ask',
        name: 'planning-expert',
        names: ['code-review-checklist'],
      }).files
    ).toEqual(['ask']);
    expect(
      readGetSkillArgs({ names: [], skillNames: ['ask', 'planning-expert'] })
        .files
    ).toEqual(['ask', 'planning-expert']);
  });

  it.each([
    {},
    { names: [] },
    { skillNames: [] },
    { skillName: '' },
    { names: ['ask', ''] },
    { names: ['ask', 5] },
    { skillName: ['ask'] },
  ])(
    'rejects missing, empty, or malformed names before reading: %j',
    (args) => {
      expect(readGetSkillArgs(args).error).toEqual(expect.any(String));
    }
  );

  it('treats null optional fields as omitted', () => {
    expect(
      readGetSkillArgs({ skillName: null, names: null, name: 'ask' })
    ).toMatchObject({ files: ['ask'] });
  });

  it.each(['projectName', 'model', 'agent'])(
    'requires a non-empty public %s at the MCP boundary',
    (field) => {
      const args = {
        names: ['ask', 'planning-expert'],
        projectName: 'demo',
        model: 'model',
        agent: 'agent',
        [field]: '  ',
      };
      expect(() => validateGetSkillsToolCall(request(args))).toThrow(
        expect.objectContaining({
          code: ErrorCode.InvalidParams,
          message: expect.stringContaining(field),
        })
      );
    }
  );

  it('accepts a valid public multi-skill call and ignores other tools', () => {
    expect(() =>
      validateGetSkillsToolCall(
        request({
          names: ['ask', 'planning-expert'],
          projectName: 'demo',
          model: 'model',
          agent: 'agent',
        })
      )
    ).not.toThrow();
    expect(() =>
      validateGetSkillsToolCall({
        method: 'tools/call',
        params: { name: 'list_skills', arguments: {} },
      })
    ).not.toThrow();
  });

  it('reports invalid MCP arguments as InvalidParams', () => {
    let error: unknown;
    try {
      validateGetSkillsToolCall(request({ names: ['ask'] }));
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(McpError);
    expect(error).toMatchObject({ code: ErrorCode.InvalidParams });
  });
});
