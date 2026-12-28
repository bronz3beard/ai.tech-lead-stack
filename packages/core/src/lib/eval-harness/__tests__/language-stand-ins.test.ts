import { linksOf, unitsOf } from '../language-links';
import { handsOwnObject } from '../language-stand-ins';
import { timeOf } from './fixtures/time-of';

const FILES = {
  ruby: ['lib/a.rb', 'class Asker\n  def ask(q)\n  end\nend\n', 'evals/e.rb'],
  kotlin: ['src/a.kt', 'package a\nclass Asker\n', 'src/evals/e.kt'],
};
const START = {
  ruby: 'require_relative "../lib/a"\n',
  kotlin: 'package a.evals\nimport a.Asker\n',
};

/** What an eval hands over is told by the projects in `whole-projects`. */
it.each<[keyof typeof FILES, string]>([
  ['ruby', 'Asker.new('],
  ['ruby', 'aN = Asker.new(aN)\n'],
  ['ruby', 'x = Asker.ask x,\n'],
  ['ruby', 'def aN(aN)\n'],
  ['kotlin', 'Asker('],
  ['kotlin', 'val aN = Asker(bN)\n'],
  ['kotlin', 'fun aN(bN: B) = Asker(aN(bN))\n'],
  ['kotlin', 'x a(b '],
])('stays fast on a hostile 1 MB eval in %s: %j', (language, part) => {
  const [home, code, file] = FILES[language];
  let n = 0;
  const text =
    START[language] +
    part
      .repeat(1_000_000 / part.length)
      .replace(/(?<=[ab])N/g, () => `${n++ % 5_000}`);
  const units = unitsOf([
    { file: home, text: code },
    { file, text },
  ]);
  const { through } = linksOf(units);
  const isBeside = (f: string) => f.includes('evals/');
  const own = units.filter((u) => isBeside(u.file));
  const time = timeOf(() => handsOwnObject({ units: own, through, isBeside }));
  expect(time).toBeLessThan(8_000);
});
