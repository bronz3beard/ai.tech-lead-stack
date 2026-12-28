import { graphOf, type Files } from './fixtures/graph-of';

const PACKAGE = JSON.stringify({
  name: 'app',
  dependencies: {
    '@ai-sdk/openai-compatible': '3',
    ai: '7',
    openai: '6',
  },
});
const HOST = 'http://localhost:11434';
const CREATE =
  "import { createOpenAICompatible } from '@ai-sdk/openai-compatible';\n";
const LOCAL = `${CREATE}export const local = createOpenAICompatible({ name: 'l', baseURL: '${HOST}/v1' });\n`;
const URL_FILE = `export const URL = '${HOST}/v1';\n`;
const BARE = `export const URL = process.env.OLLAMA ?? '${HOST}';\n`;
/** A file with a call that asks `model`. */
const chat = (model: string, head = '') =>
  `import { generateText } from 'ai';\n${head}\nexport const ask = (q) => generateText({ model: ${model}, prompt: q });\n`;
const FROM = "import { local } from './models';";
const CHAT = chat("local('qwen3:8b')", FROM);
/** Its model comes from somewhere else. */
const ANY = `import { generateText } from 'ai';\nexport const run = (model, q) => generateText({ model, prompt: q });\n`;
/** Its model surely is another one. */
const CLOUD = chat(
  "anthropic('claude-opus-5-5')",
  "import { anthropic } from '@ai-sdk/anthropic';"
);

/** The place of each address: `gap` or `unknown` for its missing eval, with the
 * files to open. */
async function places(files: Files) {
  const { touchpoints, gaps, notes } = await graphOf({
    'package.json': PACKAGE,
    ...files,
  });
  const calls = touchpoints.filter((t) => t.callee !== 'endpoint');
  // Each row has at least one call, and no call may go.
  expect(calls.length).toBeGreaterThan(0);
  return touchpoints
    .filter((t) => t.callee === 'endpoint')
    .map((t) => {
      const isGap = gaps.some((g) => g.touchpointId === t.id);
      const evals = (notes ?? []).filter(
        (n) => n.touchpointId === t.id && n.rung === 'CL-EVAL'
      );
      return [
        t.id,
        isGap ? 'gap' : 'unknown',
        ...evals.flatMap((n) => n.evidence),
      ].join(' ');
    });
}

const OWN = ['src/models.ts#endpoint:1 gap'];
const OWN_URL = ['src/url.ts#endpoint:1 gap'];
const inDoubt = (...files: string[]) => [
  ['src/models.ts#endpoint:1 unknown', ...files].join(' '),
];

type Row = [string, Files, string[]];
// prettier-ignore
const USED: [string, Files][] = [
  ['a client', { 'src/models.ts': LOCAL, 'src/chat.ts': CHAT }],
  ['a client that two calls use', { 'src/models.ts': LOCAL, 'src/chat.ts': CHAT, 'src/b.ts': CHAT }],
  ['an address', { 'src/url.ts': URL_FILE, 'src/chat.ts': "import OpenAI from 'openai';\nimport { URL } from './url';\nconst c = new OpenAI({ baseURL: URL });\nexport const ask = (q) => c.responses.create({ model: 'm', input: q });\n" }],
  ['an address with a setting before it and a path after it', { 'src/url.ts': BARE, 'src/chat.ts': chat("local('m')", `${CREATE}import { URL } from './url';\nconst local = createOpenAICompatible({ baseURL: \`\${URL}/v1\` });`) }],
  ['an address that a class keeps', { 'src/url.ts': URL_FILE, 'src/chat.ts': "import OpenAI from 'openai';\nimport { URL } from './url';\nexport class Chat {\n  private client;\n  constructor(url = URL) {\n    this.client = new OpenAI({ baseURL: url });\n  }\n  ask(q) {\n    return this.client.responses.create({ model: 'm', input: q });\n  }\n}\n" }],
  ['a client behind a function', { 'src/models.ts': `${LOCAL.replace('export ', '')}export function getModel(id) {\n  return local(id);\n}\n`, 'src/chat.ts': chat("getModel('m')", "import { getModel } from './models';") }],
  ['one of the models in an object', { 'src/models.ts': `${LOCAL}export const models = { fast: local('m') };\n`, 'src/chat.ts': chat('models.fast', "import { models } from './models';") }],
  ['a model given to a function', { 'src/models.ts': LOCAL, 'src/run.ts': ANY, 'src/main.ts': `import { local } from './models';\nimport { run } from './run';\nawait run(local('m'), 'q');\n` }],
  ['a client passed on by an index', { 'src/models.ts': LOCAL, 'src/index.ts': "import { local } from './models';\nexport * from './models';\nconsole.log(local);\n", 'src/chat.ts': CHAT.replace('./models', './index') }],
  ['a client behind an alias', { 'src/lib/models.ts': LOCAL, 'src/chat.ts': CHAT.replace('./models', '@/lib/models') }],
  ['a client of a whole file', { 'src/models.ts': LOCAL, 'src/chat.ts': chat("all.local('m')", "import * as all from './models';") }],
  ['an address that is also asked whether it is up', { 'src/url.ts': BARE, 'src/up.ts': 'import { URL } from \'./url\';\nconsole.log(URL);\nconst isHere = URL.includes(\'localhost\');\nexport async function isUp() {\n  const { ok } = await fetch(`${URL}/api/tags`);\n  if (!ok && isHere) throw new Error(`Nothing at ${URL}`);\n}\n', 'src/chat.ts': chat("local('m')", `${CREATE}import { URL } from './url';\nconst local = createOpenAICompatible({ baseURL: URL });`) }],
];
// prettier-ignore
const NOT_USED: Row[] = [
  ['a client that nobody uses', { 'src/models.ts': LOCAL, 'src/chat.ts': ANY }, OWN],
  ['a client whose model nobody uses', { 'src/models.ts': `${LOCAL}export const { fast } = { fast: local('m') };\nexport const slow = local('m');\n`, 'src/chat.ts': ANY }, OWN],
  ['an address that only a request uses', { 'src/url.ts': BARE, 'src/ask.ts': "import { URL } from './url';\nexport const ask = (body) => fetch(`${URL}/api/chat`, { method: 'POST', body });\n", 'src/chat.ts': ANY }, OWN_URL],
  ['an address that a listed call and a request use', { 'src/url.ts': BARE, 'src/ask.ts': "import { URL } from './url';\nexport const ask = (body) => fetch(`${URL}/api/chat`, { method: 'POST', body });\n", 'src/chat.ts': chat("local('m')", `${CREATE}import { URL } from './url';\nconst local = createOpenAICompatible({ baseURL: URL });`) }, OWN_URL],
  ['the address of a call', { 'src/url.ts': `export const URL = '${HOST}/api/chat';\n`, 'src/ask.ts': "import { URL } from './url';\nsend(URL);\n", 'src/chat.ts': ANY }, OWN_URL],
  ['an address beside the setting that a call reads', { 'src/models.ts': `export const settings = { url: '${HOST}', model: 'gpt-6' };\n`, 'src/chat.ts': chat('settings.model', "import { settings } from './models';") }, OWN],
  ['an address that a prompt names', { 'src/url.ts': BARE, 'src/chat.ts': CLOUD.replace('prompt: q', 'prompt: URL').replace('\n', "\nimport { URL } from './url';\n") }, OWN_URL],
  ['a client that no listed call can have', { 'src/models.ts': LOCAL, 'src/agent.ts': `${FROM}\nregister(local);\n`, 'src/chat.ts': CLOUD }, OWN],
  ['the second of two addresses', { 'src/models.ts': `${LOCAL}export const other = createOpenAICompatible({ baseURL: '${HOST}/v1' });\n`, 'src/chat.ts': CHAT }, ['src/models.ts#endpoint:2 gap']],
];
// prettier-ignore
const UNSURE: Row[] = [
  ['a client given to code that is not read', { 'src/models.ts': LOCAL, 'src/start.ts': `${FROM}\ncontainer.set('ai', local);\n`, 'src/chat.ts': ANY }, inDoubt('src/start.ts')],
  ['a client that a listed call and other code use', { 'src/models.ts': LOCAL, 'src/chat.ts': CHAT, 'src/agent.ts': `import { Agent } from 'agents';\n${FROM}\nconst agent = new Agent({ model: local('m') });\nexport const go = async () => console.log(await agent.run('q'));\n` }, inDoubt('src/agent.ts')],
  ['a client given to a package', { 'src/models.ts': LOCAL, 'src/chat.ts': CHAT, 'src/check.ts': `import { grade } from 'graders';\n${FROM}\nconst grades = await grade({ model: local('m') });\nconsole.log(grades);\n` }, inDoubt('src/check.ts')],
  ['an address given to a package', { 'src/models.ts': `export const url = '${HOST}';\n`, 'src/start.ts': "import { configure } from 'agents';\nimport { url } from './models';\nconfigure({ url });\n", 'src/chat.ts': ANY }, inDoubt('src/start.ts')],
  ['an address that a package asks', { 'src/models.ts': `export const url = '${HOST}';\n`, 'src/start.ts': "import { ask } from 'agents';\nimport { url } from './models';\nconst answer = await ask(url, 'q');\nconsole.log(answer);\n", 'src/chat.ts': chat("createOpenAICompatible({ baseURL: url })('m')", `${CREATE}import { url } from './models';`) }, inDoubt('src/start.ts')],
  ['a model taken out of an object', { 'src/models.ts': `${LOCAL}export const { fast } = { fast: local('m') };\n`, 'src/chat.ts': chat('fast', "import { fast } from './models';") }, inDoubt('src/chat.ts')],
  ['a client loaded while the program runs', { 'src/models.ts': LOCAL, 'src/start.ts': "const { local } = await import('./models');\nstart(local);\n", 'src/chat.ts': ANY }, inDoubt('src/start.ts')],
  ['a client of another package of the repository', { 'packages/ai/package.json': JSON.stringify({ name: '@me/ai' }), 'packages/ai/src/models.ts': LOCAL, 'packages/ai/src/index.ts': "export * from './models';\n", 'web/chat.ts': CHAT.replace('./models', '@me/ai') }, ['packages/ai/src/models.ts#endpoint:1 unknown web/chat.ts']],
];

describe('an address in another file than the call', () => {
  it.each(USED)('belongs to the call that uses %s', async (_, files) => {
    expect(await places(files)).toEqual([]);
  });

  it.each(NOT_USED)('is a place of its own: %s', async (_, files, expected) => {
    expect(await places(files)).toEqual(expected);
  });

  it.each(UNSURE)('may belong to a call: %s', async (_, files, expected) => {
    expect(await places(files)).toEqual(expected);
  });

  // prettier-ignore
  it.each<Row>([
    ['a function', { 'src/models.ts': `${LOCAL}export const getModel = (id) => local(id);\n`, 'src/chat.ts': chat("getModel('m')", "import { getModel } from './models';") }, ['LR7-context-budget']],
    ['an object', { 'src/models.ts': `export const at = { local: { url: '${HOST}' } };\n`, 'src/chat.ts': chat("createOpenAICompatible({ baseURL: at.local.url })('m')", `${CREATE}import { at } from './models';`) }, ['LR7-context-budget']],
    ['an object, in the cloud', { 'src/models.ts': "export const at = { url: 'https://api.openai.com/v1' };\n", 'src/chat.ts': chat("createOpenAICompatible({ baseURL: at.url })('m')", `${CREATE}import { at } from './models';`) }, []],
  ])('gives the call its checks from behind %s', async (_, files, expected) => {
    const { touchpoints, gaps } = await graphOf({ 'package.json': PACKAGE, ...files });
    expect(touchpoints.map((t) => t.id)).toEqual(['src/chat.ts#generateText:1']);
    expect(gaps.map((g) => g.requirement).filter((id) => id.startsWith('LR7'))).toEqual(expected);
  });

  it('is named with the file to open when that is not sure', async () => {
    const { couldNotSee, touchpoints } = await graphOf(UNSURE[0][1]);
    expect(couldNotSee.join('\n')).toContain(
      'src/models.ts:2: an address that may belong to a call in this list; look in src/start.ts'
    );
    const place = touchpoints.find((t) => t.callee === 'endpoint')!;
    expect(place.unknown).toEqual(
      expect.arrayContaining(
        place.requirements.required.map((id) => `control:${id}`)
      )
    );
  });
});

const GO = (body: string, imports = '') =>
  `package main\n\nimport (\n\t"github.com/openai/openai-go/v3"\n${imports})\n\n${body}\n`;
const GO_CLIENT = GO(
  `func main() {\n\tclient := openai.NewClient(option.WithBaseURL("${HOST}/v1"))\n\tdigest.Ask(client, "q")\n}`
);
const GO_CALL = GO(
  'func Ask(client openai.Client, q string) {\n\tclient.Responses.New(ctx, params)\n}'
);
const PY_CLIENT = `from openai import OpenAI\n\nclient = OpenAI(base_url="${HOST}/v1")\n`;
const PY_CALL =
  'from openai import OpenAI\n\ndef ask(client: OpenAI, q):\n    return client.responses.create(model="m", input=q)\n';
const PY_URL = `OLLAMA_URL = "${HOST}"\n`;
const PY_UNREAD =
  'from openai import OpenAI\nimport settings\n\nclient = OpenAI(base_url=settings.OLLAMA_URL)\n\ndef ask(q):\n    return client.responses.create(model="m", input=q)\n';

// prettier-ignore
const IN_OTHERS: Row[] = [
  ['Go: a client given to the call', { 'main.go': GO_CLIENT, 'digest/ask.go': GO_CALL }, ['main.go#endpoint:1 unknown digest/ask.go']],
  ['Python: a client given to the call', { 'client.py': PY_CLIENT, 'ask.py': PY_CALL }, ['client.py#endpoint:1 unknown ask.py']],
  ['Python: an address that the call reads from a setting', { 'settings.py': PY_URL, 'ask.py': PY_UNREAD }, ['settings.py#endpoint:1 unknown ask.py']],
  ['Python: a client with no call that is listed', { 'client.py': PY_CLIENT }, ['client.py#endpoint:1 gap']],
  ['Python: a client beside the call of another package', { 'client.py': PY_CLIENT, 'ask.py': 'import ollama\n\ndef ask(q):\n    return ollama.chat(model="m", messages=q)\n' }, ['client.py#endpoint:1 gap']],
  ['Python: a client beside a call in Go', { 'client.py': PY_CLIENT, 'ask.go': GO_CALL }, ['client.py#endpoint:1 gap']],
  ['Python: an address beside a call in Go that reads one', { 'settings.py': PY_URL, 'ask.go': GO('func Ask(q string) {\n\tclient := openai.NewClient(option.WithBaseURL(cfg.URL))\n\tclient.Responses.New(ctx, params)\n}') }, ['settings.py#endpoint:1 gap']],
  ['Python: an address beside a call that has its own', { 'settings.py': PY_URL, 'ask.py': PY_CALL }, ['settings.py#endpoint:1 gap']],
  ['Python: an address that its own file asks', { 'settings.py': `${PY_URL}\ndef up(q):\n    return requests.post(f"{OLLAMA_URL}/api/chat", json=q)\n`, 'ask.py': PY_UNREAD }, ['settings.py#endpoint:1 gap']],
  ['Go: the address of a request', { 'main.go': GO(`func main() {\n\thttp.Post("${HOST}/api/chat", "application/json", body)\n}`), 'digest/ask.go': GO_CALL }, ['main.go#endpoint:1 gap']],
];

describe('an address in another file than the call, in other languages', () => {
  it.each(IN_OTHERS)('%s', async (_, files, expected) => {
    expect(await places({ 'src/chat.ts': CLOUD, ...files })).toEqual(expected);
  });
});
