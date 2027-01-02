import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  CallToolRequestSchema,
  ErrorCode,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { GET_SKILLS_TOOL, runGetSkillsToolCall } from '../get-skills-tool.js';

const publicArgs = {
  projectName: 'demo',
  model: 'model',
  agent: 'agent',
};

describe('get_skills MCP SDK contract', () => {
  let client: Client;
  let server: McpServer;
  let handleGetSkills: jest.Mock;

  beforeEach(async () => {
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    handleGetSkills = jest.fn(async (args: Record<string, unknown>) => ({
      content: (args.names as string[]).map((name) => ({
        type: 'text' as const,
        text: `${name} body`,
      })),
      isError: false,
    }));

    server = new McpServer(
      { name: 'test-server', version: '1.0.0' },
      { capabilities: { tools: {} } }
    );
    server.server.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: [GET_SKILLS_TOOL],
    }));
    server.server.setRequestHandler(CallToolRequestSchema, (request, extra) =>
      runGetSkillsToolCall(request, { handleGetSkills }, extra.signal)
    );

    client = new Client({ name: 'test-client', version: '1.0.0' });
    await server.connect(serverTransport);
    await client.connect(clientTransport);
  });

  afterEach(async () => {
    await client.close();
    await server.close();
  });

  it('advertises multi-name input and returns every skill in request order', async () => {
    const listed = await client.listTools();
    const tool = listed.tools.find(({ name }) => name === 'get_skills');
    expect(tool?.inputSchema).toMatchObject({
      required: ['projectName', 'model', 'agent'],
      properties: {
        skillName: { type: 'string' },
        name: { type: 'string' },
        names: expect.any(Object),
        skillNames: expect.any(Object),
      },
    });

    const result = await client.callTool({
      name: 'get_skills',
      arguments: { names: ['second', 'first'], ...publicArgs },
    });

    expect(result.content).toEqual([
      { type: 'text', text: 'second body' },
      { type: 'text', text: 'first body' },
    ]);
    expect(handleGetSkills).toHaveBeenCalledWith(
      expect.objectContaining({ names: ['second', 'first'] }),
      expect.anything()
    );
  });

  it.each(['projectName', 'model', 'agent'])(
    'returns InvalidParams for a blank public %s without loading skills',
    async (field) => {
      await expect(
        client.callTool({
          name: 'get_skills',
          arguments: {
            names: ['first'],
            ...publicArgs,
            [field]: '  ',
          },
        })
      ).rejects.toMatchObject({ code: ErrorCode.InvalidParams });
      expect(handleGetSkills).not.toHaveBeenCalled();
    }
  );

  it('returns InvalidParams for missing or empty skill names', async () => {
    for (const names of [undefined, [], ['']]) {
      await expect(
        client.callTool({
          name: 'get_skills',
          arguments: { names, ...publicArgs },
        })
      ).rejects.toMatchObject({ code: ErrorCode.InvalidParams });
    }
    expect(handleGetSkills).not.toHaveBeenCalled();
  });
});
