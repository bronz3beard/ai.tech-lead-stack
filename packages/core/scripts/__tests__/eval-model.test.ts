import { evalModel, strongest, type Ollama } from '../eval-model';

const LS =
  'NAME            ID     SIZE      MODIFIED\nsmall:4b        a      3.3 GB    1 day ago\nbig:95b         b      53 GB     1 day ago\nembed:latest    c      274 MB    1 day ago\nfar:cloud       d      -         1 day ago\n';
const SHOW: Record<string, string> = {
  'small:4b': '4.2B',
  'big:95b': '98.5B',
  'embed:latest': '137M',
  'far:cloud': '671B',
};
function fake({ loaded = [] as string[] } = {}) {
  const calls: string[] = [];
  const run: Ollama = (args) => {
    calls.push(args.join(' '));
    const [verb, name] = args;
    if (verb === 'ls') return LS;
    if (verb === 'ps')
      return `NAME    ID    SIZE    PROCESSOR    CONTEXT    UNTIL\n${loaded.map((n) => `${n}    x    1 GB    100% GPU    32768    Forever\n`).join('')}`;
    return `  Model\n    parameters    ${SHOW[name]}\n  Capabilities\n    ${name.startsWith('embed') ? 'embedding' : 'completion'}\n`;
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
it('without a key and without Ollama it warns and does not fail', () => {
  const { chosen, said } = choose({ run: () => null });
  expect(chosen).toBeNull();
  expect(said).toMatch(/optional/);
});
