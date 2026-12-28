import { evalModel, strongest, type Ollama } from '../eval-model';

const LS =
  'NAME            ID     SIZE      MODIFIED\nsmall:4b        a      3.3 GB    1 day ago\nbig:95b         b      53 GB     1 day ago\nembed:latest    c      274 MB    1 day ago\nfar:cloud       d      -         1 day ago\n';
const SHOW: Record<string, string> = {
  'small:4b': '4.2B',
  'big:95b': '98.5B',
  'embed:latest': '137M',
  'far:cloud': '671B',
};
function fake({ loaded = [] as string[], broken = [] as string[] } = {}) {
  const calls: string[] = [];
  const run: Ollama = (args) => {
    calls.push(args.join(' '));
    const [verb, name] = args;
    if (verb === 'ls') return LS;
    if (verb === 'ps')
      return `NAME    ID    SIZE    PROCESSOR    CONTEXT    UNTIL\n${loaded.map((n) => `${n}    x    1 GB    100% GPU    32768    Forever\n`).join('')}`;
    if (verb === 'show')
      return `  Model\n    parameters    ${SHOW[name]}\n  Capabilities\n    ${name.startsWith('embed') ? 'embedding' : 'completion'}\n`;
    if (broken.includes(name)) return null;
    loaded.push(name);
    return '';
  };
  return { run, calls };
}
const old = { ...process.env };
afterEach(() => {
  process.env = { ...old };
});
function choose(o: Partial<Parameters<typeof evalModel>[0]>) {
  const said: string[] = [];
  return {
    chosen: evalModel({ keys: 'A_KEY', say: (l) => said.push(l), ...o }),
    said: said.join('\n'),
  };
}

it('lists the models here that answer text, most parameters first', () => {
  expect(strongest(fake().run)).toEqual([
    { name: 'big:95b', size: '98.5B' },
    { name: 'small:4b', size: '4.2B' },
  ]);
});
it('compares sizes in thousands, millions, billions and trillions', () => {
  const sizes: Record<string, string> = {
    a: '900K',
    b: '800M',
    c: '70B',
    d: '1.5T',
  };
  const run: Ollama = ([verb, name]) =>
    verb === 'ls'
      ? `NAME    ID    SIZE\n${Object.keys(sizes)
          .map((n) => `${n}    x    1 GB\n`)
          .join('')}`
      : `    parameters    ${sizes[name]}\n    completion\n`;
  expect(strongest(run).map((m) => m.size)).toEqual([
    '1.5T',
    '70B',
    '800M',
    '900K',
  ]);
});
it('lists nothing without Ollama', () => {
  expect(strongest(() => null)).toEqual([]);
});
it('uses the cloud model when there is a key, and never starts Ollama', () => {
  const { run, calls } = fake();
  expect(choose({ cloud: 'claude', run }).chosen).toEqual({
    id: 'claude',
    isLocal: false,
  });
  expect(calls).toEqual([]);
});
it('without a key it warns, then uses the strongest model that is loaded', () => {
  process.env.OLLAMA_HOST = '0.0.0.0';
  const { chosen, said } = choose({ run: fake({ loaded: ['big:95b'] }).run });
  expect(chosen).toEqual({ id: 'big:95b', isLocal: true });
  expect(said).toMatch(
    'Warning: no API key is set (A_KEY). Trying a model in Ollama.'
  );
  expect(process.env.LOCAL_MODEL_NAME).toBe('big:95b');
  expect(process.env.LOCAL_MODEL_ENDPOINT).toBe('http://localhost:11434/v1');
  expect(process.env.LOCAL_MODEL_CONTEXT_TOKENS).toBe('32768');
});
it.each([
  [undefined, 'http://localhost:11434/v1'],
  ['box:8080', 'http://box:8080/v1'],
  [':8080', 'http://localhost:8080/v1'],
  ['localhost:11434/', 'http://localhost:11434/v1'],
  ['127.0.0.1/', 'http://127.0.0.1:11434/v1'],
  ['::1', 'http://[::1]:11434/v1'],
  ['[::1]:8080', 'http://[::1]:8080/v1'],
  ['box/ollama', 'http://box:11434/ollama/v1'],
  ['https://box/', 'https://box/v1'],
])('reads OLLAMA_HOST %s as Ollama does', (host, endpoint) => {
  if (host) process.env.OLLAMA_HOST = host;
  else delete process.env.OLLAMA_HOST;
  choose({ run: fake({ loaded: ['big:95b'] }).run });
  expect(process.env.LOCAL_MODEL_ENDPOINT).toBe(endpoint);
});
it('drops an old context size when Ollama does not show one', () => {
  process.env.LOCAL_MODEL_CONTEXT_TOKENS = '200000';
  const { run } = fake({ loaded: ['big:95b'] });
  const noContext: Ollama = (args) =>
    run(args)?.replace('CONTEXT    ', '').replace('32768    ', '') ?? null;
  expect(choose({ run: noContext }).chosen?.id).toBe('big:95b');
  expect(process.env.LOCAL_MODEL_CONTEXT_TOKENS).toBeUndefined();
});
it('without a key and without Ollama it warns and does not fail', () => {
  const { chosen, said } = choose({ run: () => null });
  expect(chosen).toBeNull();
  expect(said).toMatch(/optional/);
});
it('loads the strongest model when it is not loaded, and says so first', () => {
  const { run, calls } = fake();
  const { chosen, said } = choose({ run });
  expect(calls).toContain('run big:95b ');
  expect(chosen).toEqual({ id: 'big:95b', isLocal: true });
  expect(said).toMatch(/Loading big:95b/);
});
it('does not load a model that is loaded, and never stops one', () => {
  const { run, calls } = fake({ loaded: ['big:95b'] });
  expect(choose({ run }).chosen?.id).toBe('big:95b');
  expect(calls.filter((c) => /^(run|stop) /.test(c))).toEqual([]);
});
it('takes the next one when the strongest does not load', () => {
  const { chosen, said } = choose({ run: fake({ broken: ['big:95b'] }).run });
  expect(chosen?.id).toBe('small:4b');
  expect(said).toMatch(/big:95b did not load/);
});
it('takes the next one when Ollama says yes but the model is not loaded', () => {
  const { run } = fake();
  const forgets: Ollama = (args) =>
    args.join(' ') === 'run big:95b ' ? '' : run(args);
  expect(choose({ run: forgets }).chosen?.id).toBe('small:4b');
});
it('--model picks a local model even with a key, and names the choices when it is unknown', () => {
  expect(
    choose({ cloud: 'claude', wanted: 'small:4b', run: fake().run }).chosen
  ).toEqual({ id: 'small:4b', isLocal: true });
  expect(() => choose({ wanted: 'nope', run: fake().run })).toThrow(
    /big:95b, small:4b/
  );
});
it.each(['', ' '])('an empty --model (%j) stops, also with a key', (wanted) => {
  const { run, calls } = fake();
  expect(() => choose({ wanted, cloud: 'cloud-model', run })).toThrow(
    '--model needs a name'
  );
  expect(calls).toEqual([]);
});
