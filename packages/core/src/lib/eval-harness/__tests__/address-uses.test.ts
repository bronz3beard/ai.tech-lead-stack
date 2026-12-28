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
  ['a client passed on by the index of its folder', { 'src/models.ts': LOCAL, 'src/index.ts': "export * from './models';\n", 'src/chat.ts': CHAT.replace('./models', '.') }],
  ['a client behind an alias', { 'src/lib/models.ts': LOCAL, 'src/chat.ts': CHAT.replace('./models', '@/lib/models') }],
  ['a client of a whole file', { 'src/models.ts': LOCAL, 'src/chat.ts': chat("all.local('m')", "import * as all from './models';") }],
  ['a client beside another value that a Vue file uses', { 'src/models.ts': `${LOCAL}export const LIMIT = 5;\n`, 'src/chat.ts': CHAT, 'src/Chat.vue': "<script setup>\nimport { LIMIT } from './models';\n</script>\n" }],
  ['a client beside another value that is required', { 'src/models.ts': `${LOCAL}export const LIMIT = 5;\n`, 'src/chat.ts': CHAT, 'src/start.js': "start(require('./models').LIMIT);\n" }],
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
  ['a client read from a file that is loaded while the program runs', { 'src/models.ts': LOCAL, 'src/chat.ts': CHAT, 'src/start.ts': "const models = await import('./models');\nstart(models.local);\n" }, inDoubt('src/start.ts')],
  ['a client of a file that is required', { 'src/models.ts': LOCAL, 'src/chat.ts': CHAT, 'src/start.js': "start(require('./models').local);\n" }, inDoubt('src/start.js')],
  ['the default client of a file that is required', { 'src/models.ts': LOCAL.replace('export const local =', 'export default'), 'src/chat.ts': CHAT.replace('{ local }', 'local'), 'src/start.js': "start(require('./models'));\n" }, inDoubt('src/start.js')],
  ['a client passed on with its whole file', { 'src/models.ts': LOCAL, 'src/chat.ts': CHAT, 'src/index.ts': "export * as models from './models';\n", 'src/start.ts': "import { models } from './index';\nstart(models.local);\n" }, inDoubt('src/index.ts')],
  ['a client passed on with the name of its file', { 'src/models.ts': LOCAL, 'src/chat.ts': CHAT, 'src/index.ts': "import * as models from './models';\nexport { models };\n", 'src/start.ts': "import { models } from './index';\nstart(models.local);\n" }, inDoubt('src/index.ts')],
  ['a client that other code gets by the index of its folder', { 'src/models.ts': LOCAL, 'src/index.ts': "export * from './models';\n", 'src/chat.ts': CHAT, 'src/jobs/start.ts': "import { local } from '..';\nstart(local);\n" }, inDoubt('src/jobs/start.ts')],
  ['a client that a Vue file uses', { 'src/models.ts': LOCAL, 'src/chat.ts': CHAT, 'src/Chat.vue': `<script setup>\n${FROM}\nstart(local);\n</script>\n` }, inDoubt('src/Chat.vue')],
  ['a client that a Svelte file gets by an index', { 'src/models.ts': LOCAL, 'src/index.ts': "export * from './models';\n", 'src/chat.ts': CHAT, 'src/Chat.svelte': "<script>\n  import { local } from './index';\n  start(local);\n</script>\n" }, inDoubt('src/Chat.svelte')],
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

/** A class that asks the client it keeps in `field`, with `more` members. */
const AI = (field: string, more = '') =>
  `${CREATE}import { generateText } from 'ai';\nimport { URL } from './url';\nexport class Ai {\n  ${field} = createOpenAICompatible({ baseURL: URL });\n  ask(q) {\n    return generateText({ model: this.${field.split(' ').at(-1)}('m'), prompt: q });\n  }\n  ${more}\n}\n`;
const KEPT = AI('local');
const GET = 'get local() {\n    return this.#own;\n  }';
/** Another file with an instance of the class. */
const withAi = (code: string) =>
  `import { Ai } from './ai';\nconst ai: Ai = new Ai();\n${code}\n`;
const ASKS_AI = chat(
  "ai.local('m')",
  "import { Ai } from './ai';\nconst ai = new Ai();"
);
/** The client in an object that `code` exports; a listed call asks it. */
const inObject = (code: string) =>
  `${CREATE}import { generateText } from 'ai';\nimport { URL } from './url';\nconst local = createOpenAICompatible({ baseURL: URL });\nexport const ask = (q) => generateText({ model: local('m'), prompt: q });\n${code}\n`;
/** A class that asks what the class below it keeps. */
const BASE =
  "import { generateText } from 'ai';\nexport class Base {\n  ask(q) {\n    return generateText({ model: this.local('m'), prompt: q });\n  }\n}\n";
const BELOW = `${CREATE}import { Base } from './base';\nimport { URL } from './url';\nexport class Ai extends Base {\n  local = createOpenAICompatible({ baseURL: URL });\n}\n`;
const urlInDoubt = (file: string) => [`src/url.ts#endpoint:1 unknown ${file}`];

// prettier-ignore
const KEPT_USED: [string, Files][] = [
  ['a public field that only its class reads', { 'src/ai.ts': KEPT, 'src/main.ts': withAi("await ai.ask('q');") }],
  ['a public field that a listed call reads', { 'src/ai.ts': KEPT, 'src/chat.ts': ASKS_AI }],
  ['a field of the class itself, that is a type too', { 'src/ai.ts': AI('static local').replace('this.', 'Ai.'), 'src/main.ts': withAi("await ai.ask('q');") }],
  ['a getter that a listed call reads', { 'src/ai.ts': AI('#own', GET), 'src/chat.ts': ASKS_AI }],
  ['a method that a listed call uses', { 'src/ai.ts': AI('#own', 'get() {\n    return this.#own;\n  }'), 'src/chat.ts': ASKS_AI.replace('ai.local', 'ai.get()') }],
  ['a private field of an object that is handed on', { 'src/ai.ts': AI('private local'), 'src/main.ts': withAi('register(ai);') }],
  ['a protected field of an object that is handed on', { 'src/ai.ts': AI('protected local'), 'src/main.ts': withAi('register(ai);') }],
  ['a private field that the constructor names', { 'src/ai.ts': KEPT.replace(/ {2}local = (.+);/, '  constructor(private local = $1) {}'), 'src/main.ts': withAi('register(ai);') }],
  ['a public field that other code sets', { 'src/ai.ts': KEPT, 'src/main.ts': withAi('ai.local = undefined;') }],
  ['a private field of an object that a package gets', { 'src/ai.ts': AI('private local'), 'src/main.ts': `import { serve } from 'served';\n${withAi('serve(ai).start();')}` }],
  ['a public field below a class of a package', { 'src/ai.ts': KEPT.replace('Ai {', 'Ai extends EventEmitter {').replace('\n', "\nimport { EventEmitter } from 'node:events';\n") }],
  ['a public field below a class of the language', { 'src/ai.ts': KEPT.replace('Ai {', 'Ai extends EventTarget {') }],
  ['a field that the class above it in the same file reads', { 'src/ai.ts': BELOW.replace("import { Base } from './base';\n", BASE) }],
  ['a field that the class above it reads', { 'src/base.ts': BASE, 'src/ai.ts': BELOW }],
  ['a `#` field of a class that is handed on', { 'src/ai.ts': AI('#local'), 'src/main.ts': "import { Ai } from './ai';\nregister(Ai);\n" }],
  ['a public field of a class with a method that is bound', { 'src/ai.ts': AI('local', 'constructor() {\n    this.ask = this.ask.bind(this);\n  }') }],
  ['an object that only a listed call reads', { 'src/ai.ts': inObject('export const ai = { local };'), 'src/chat.ts': chat("ai.local('m')", "import { ai } from './ai';") }],
  ['a function that only a listed call uses', { 'src/ai.ts': inObject('export const getLocal = () => local;'), 'src/chat.ts': chat("getLocal()('m')", "import { getLocal } from './ai';") }],
];
// prettier-ignore
const KEPT_UNSURE: [string, Files, string][] = [
  ['a public field that other code reads', { 'src/ai.ts': KEPT, 'src/main.ts': withAi('start(ai.local);') }, 'src/main.ts'],
  ['a field that a constructor sets', { 'src/ai.ts': KEPT.replace(/ {2}local = (.+)/, '  constructor() {\n    this.local = $1\n  }'), 'src/main.ts': withAi('start(ai.local);') }, 'src/main.ts'],
  ['a field of an object of the whole program', { 'src/ai.ts': `${KEPT}export const ai = new Ai();\n`, 'src/main.ts': "import { ai } from './ai';\nconst { local } = ai;\nstart(local);\n" }, 'src/main.ts'],
  ['a field of the class itself', { 'src/ai.ts': AI('static local').replace('this.', 'Ai.'), 'src/main.ts': "import { Ai } from './ai';\nstart(Ai.local);\n" }, 'src/main.ts'],
  ['a field that a class below it reads', { 'src/ai.ts': AI('protected local'), 'src/pic.ts': "import { Ai } from './ai';\nexport class Pic extends Ai {\n  draw() {\n    start(this.local);\n  }\n}\n" }, 'src/pic.ts'],
  ['a method that a class below it uses', { 'src/ai.ts': AI('#own', 'get() {\n    return this.#own;\n  }'), 'src/pic.ts': "import { Ai } from './ai';\nexport class Pic extends Ai {\n  draw() {\n    start(super.get());\n  }\n}\n" }, 'src/pic.ts'],
  ['a field of a class in a variable', { 'src/ai.ts': KEPT.replace('class Ai', 'const Ai = class'), 'src/main.ts': withAi('start(ai.local);') }, 'src/main.ts'],
  ['a field of a class without a name', { 'src/ai.ts': KEPT.replace('class Ai', 'default class'), 'src/main.ts': withAi('start(ai.local);').replace('{ Ai }', 'Ai') }, 'src/main.ts'],
  ['a field that is given to a method of the class', { 'src/ai.ts': AI('#local', 'go() {\n    this.use.call(this, this.#local);\n  }') }, 'src/ai.ts'],
  ['a field that the class above it hands on', { 'src/base.ts': BASE.replace('  ask', '  go() {\n    start(this.local);\n  }\n  ask'), 'src/ai.ts': BELOW }, 'src/base.ts'],
  ['a field below a class that is not found', { 'src/ai.ts': KEPT.replace('Ai {', "Ai extends withStart(Object) {") }, 'src/ai.ts'],
  ['a field below a class with another name', { 'src/ai.ts': KEPT.replace('export class Ai {', 'const Base = withStart(Object);\nexport class Ai extends Base {') }, 'src/ai.ts'],
  ['a getter that other code reads', { 'src/ai.ts': AI('#own', GET), 'src/main.ts': withAi('start(ai.local);') }, 'src/main.ts'],
  ['a method that other code uses', { 'src/ai.ts': AI('private local', 'get() {\n    return this.local;\n  }'), 'src/main.ts': withAi('start(ai.get());') }, 'src/main.ts'],
  ['a getter that makes it', { 'src/ai.ts': AI('#own', 'get local() {\n    return (this.#own ??= createOpenAICompatible({ baseURL: URL }));\n  }').replace(/#own = .+/, '#own;'), 'src/main.ts': withAi('start(ai.local);') }, 'src/main.ts'],
  ['a private field that the class hands on', { 'src/ai.ts': AI('private local', 'start() {\n    const { local } = this;\n    start(local);\n  }') }, 'src/ai.ts'],
  ['an object of the class that is handed on', { 'src/ai.ts': KEPT, 'src/main.ts': withAi('register(ai);') }, 'src/main.ts'],
  ['an object that a framework gives to a constructor', { 'src/ai.ts': KEPT, 'src/pic.ts': "import { Ai } from './ai';\nexport class Pic {\n  constructor(private ai: Ai) {}\n  draw() {\n    start(this.ai.local);\n  }\n}\n" }, 'src/pic.ts'],
  ['an object that a framework gives to a field', { 'src/ai.ts': KEPT, 'src/pic.ts': "import { Ai } from './ai';\nexport class Pic {\n  ai: Ai | undefined;\n  draw() {\n    start(this.ai?.local);\n  }\n}\n" }, 'src/pic.ts'],
  ['a class that is handed on', { 'src/ai.ts': KEPT, 'src/main.ts': "import { Ai } from './ai';\nregister(Ai);\n" }, 'src/main.ts'],
  ['an object that other code reads', { 'src/ai.ts': inObject('export const ai = { local };'), 'src/main.ts': "import { ai } from './ai';\nstart(ai.local);\n" }, 'src/main.ts'],
  ['an object whose own method hands it on', { 'src/ai.ts': inObject('export const ai = { local, go() { start(this.local); } };') }, 'src/ai.ts'],
  ['an object whose own function hands it on', { 'src/ai.ts': inObject('export const ai = { local, go: function () { start(this.local); } };') }, 'src/ai.ts'],
  ['an object whose own getter gives it back', { 'src/ai.ts': inObject('export const ai = { local, get it() { return this.local; } };'), 'src/main.ts': "import { ai } from './ai';\nstart(ai.it);\n" }, 'src/main.ts'],
  ['an object whose own method gives it back', { 'src/ai.ts': inObject('export const ai = { get() { return local; } };'), 'src/main.ts': "import { ai } from './ai';\nstart(ai.get());\n" }, 'src/main.ts'],
  ['one of two names in an object', { 'src/ai.ts': inObject('export const ai = { a: local, b: local };'), 'src/main.ts': "import { ai } from './ai';\nstart(ai.a);\n", 'src/chat.ts': chat("ai.b('m')", "import { ai } from './ai';") }, 'src/main.ts'],
  ['a function that other code uses', { 'src/ai.ts': inObject('export const getLocal = () => local;'), 'src/main.ts': "import { getLocal } from './ai';\nstart(getLocal());\n" }, 'src/main.ts'],
  ['a function that calls itself', { 'src/ai.ts': inObject('export const tree = (c) => ({ c, below: tree(c) });\ntree(local);') }, 'src/ai.ts'],
  ['a variable that is set later', { 'src/ai.ts': inObject('').replace('const local =', 'export let local;\nlocal ='), 'src/main.ts': "import { local } from './ai';\nstart(local);\n" }, 'src/main.ts'],
];

describe('a client that a class or an object keeps', () => {
  it.each(KEPT_USED)('belongs to its calls: %s', async (_, files) => {
    expect(await places({ 'src/url.ts': URL_FILE, ...files })).toEqual([]);
  });

  it.each(KEPT_UNSURE)('may be asked elsewhere: %s', async (_, files, file) => {
    const found = await places({ 'src/url.ts': URL_FILE, ...files });
    expect(found).toEqual(urlInDoubt(file));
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

const RB_CALL =
  'require "openai"\n\ndef ask(client, q)\n  client.chat(parameters: { model: "m", messages: q })\nend\n';
const JAVA_CLIENT = `import com.openai.client.OpenAIClient;\nimport com.openai.client.okhttp.OpenAIOkHttpClient;\n\nclass Clients {\n  static OpenAIClient local() {\n    return OpenAIOkHttpClient.builder().baseUrl("${HOST}/v1").build();\n  }\n}\n`;
const JAVA_CALL =
  'import com.openai.client.OpenAIClient;\n\nclass Ask {\n  static Object ask(OpenAIClient client, Object params) {\n    return client.responses().create(params);\n  }\n}\n';
const KT_CLIENT = `import com.openai.client.okhttp.OpenAIOkHttpClient\n\nval local = OpenAIOkHttpClient.builder().baseUrl("${HOST}/v1").build()\n`;
const KT_CALL =
  'import com.openai.client.OpenAIClient\n\nfun ask(client: OpenAIClient, params: Any) = client.responses().create(params)\n';
const PHP_CLIENT = `<?php\n\nuse OpenAI\\Client;\n\nfunction local(): Client\n{\n    return OpenAI::factory()->withBaseUri('${HOST}/v1')->make();\n}\n`;
const PHP_CALL =
  "<?php\n\nuse OpenAI\\Client;\n\nfunction ask(Client $client, string $q)\n{\n    return $client->chat()->create(['model' => 'm', 'messages' => $q]);\n}\n";
const CS_CLIENT = `using OpenAI;\nusing OpenAI.Chat;\n\nstatic class Clients {\n  public static ChatClient Local() => new ChatClient("m", key, new OpenAIClientOptions { Endpoint = new Uri("${HOST}/v1") });\n}\n`;
const CS_CALL =
  'using OpenAI.Chat;\n\nclass Ask {\n  public async Task<string> Run(ChatClient client, string q) {\n    var done = await client.CompleteChatAsync(new UserChatMessage(q));\n    return done.Value.Content[0].Text;\n  }\n}\n';
const RS_CLIENT = `use async_openai::{config::OpenAIConfig, Client};\n\npub fn local() -> Client<OpenAIConfig> {\n    Client::with_config(OpenAIConfig::new().with_api_base("${HOST}/v1"))\n}\n`;
const RS_CALL =
  'use async_openai::{config::OpenAIConfig, Client};\n\npub async fn ask(client: &Client<OpenAIConfig>, request: Request) -> Answer {\n    client.chat().create(request).await.unwrap()\n}\n';

// prettier-ignore
const IN_OTHERS: Row[] = [
  ['Go: a client given to the call', { 'main.go': GO_CLIENT, 'digest/ask.go': GO_CALL }, ['main.go#endpoint:1 unknown digest/ask.go']],
  ['Python: a client given to the call', { 'client.py': PY_CLIENT, 'ask.py': PY_CALL }, ['client.py#endpoint:1 unknown ask.py']],
  ['Python: an address that the call reads from a setting', { 'settings.py': PY_URL, 'ask.py': PY_UNREAD }, ['settings.py#endpoint:1 unknown ask.py']],
  ['Ruby: a client given to the call', { 'client.rb': `require "openai"\n\nCLIENT = OpenAI::Client.new(uri_base: "${HOST}/v1")\n`, 'ask.rb': RB_CALL }, ['client.rb#endpoint:1 unknown ask.rb']],
  ['Ruby: an address that the call reads from a setting', { 'settings.rb': `OLLAMA_URL = "${HOST}"\n`, 'ask.rb': RB_CALL.replace('(client, q)', '(q)\n  client = OpenAI::Client.new(uri_base: OLLAMA_URL)') }, ['settings.rb#endpoint:1 unknown ask.rb']],
  ['Java: a client given to the call', { 'Clients.java': JAVA_CLIENT, 'Ask.java': JAVA_CALL }, ['Clients.java#endpoint:1 unknown Ask.java']],
  ['Kotlin: a client given to the call', { 'Clients.kt': KT_CLIENT, 'Ask.kt': KT_CALL }, ['Clients.kt#endpoint:1 unknown Ask.kt']],
  ['PHP: a client given to the call', { 'src/clients.php': PHP_CLIENT, 'src/ask.php': PHP_CALL }, ['src/clients.php#endpoint:1 unknown src/ask.php']],
  ['C#: a client given to the call', { 'Clients.cs': CS_CLIENT, 'Ask.cs': CS_CALL }, ['Clients.cs#endpoint:1 unknown Ask.cs']],
  ['Rust: a client given to the call', { 'src/clients.rs': RS_CLIENT, 'src/ask.rs': RS_CALL }, ['src/clients.rs#endpoint:1 unknown src/ask.rs']],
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
