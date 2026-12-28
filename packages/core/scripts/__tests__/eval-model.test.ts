import { strongest, type Ollama } from '../eval-model';

const LS =
  'NAME            ID     SIZE      MODIFIED\nsmall:4b        a      3.3 GB    1 day ago\nbig:95b         b      53 GB     1 day ago\nembed:latest    c      274 MB    1 day ago\nfar:cloud       d      -         1 day ago\n';
const SHOW: Record<string, string> = {
  'small:4b': '4.2B',
  'big:95b': '98.5B',
  'embed:latest': '137M',
  'far:cloud': '671B',
};
const fake: Ollama = ([verb, name]) =>
  verb === 'ls'
    ? LS
    : `  Model\n    parameters    ${SHOW[name]}\n  Capabilities\n    ${name.startsWith('embed') ? 'embedding' : 'completion'}\n`;

it('lists the models here that answer text, most parameters first', () => {
  expect(strongest(fake)).toEqual([
    { name: 'big:95b', size: '98.5B' },
    { name: 'small:4b', size: '4.2B' },
  ]);
});
it('lists nothing without Ollama', () => {
  expect(strongest(() => null)).toEqual([]);
});
