import { parseSource } from '../ast';
import { blastOf, signalsIn } from '../blast';

const signals = (path: string, ...lines: string[]) =>
  signalsIn(parseSource({ path, text: lines.join('\n') }));
const summary = (path: string, ...lines: string[]) => {
  const { blast, blastSignals } = blastOf(signals(path, ...lines));
  return [blast, blastSignals.map((s) => `${s.level}:${s.signal}`)];
};

describe('blast', () => {
  it('is 0 with no signal', () => {
    expect(summary('src/a.ts', 'const x = 1;')).toEqual([0, []]);
  });

  it.each([
    [
      'a file write (named import)',
      [
        "import { writeFile } from 'node:fs/promises';",
        'await writeFile(p, s);',
      ],
      [1, ['1:fs writeFile']],
    ],
    [
      'a file write (namespace import)',
      ["import * as fs from 'fs';", 'fs.mkdirSync(dir);'],
      [1, ['1:fs mkdirSync']],
    ],
    [
      'a child_process import',
      ["import { spawn } from 'node:child_process';"],
      [2, ['2:import node:child_process']],
    ],
    [
      'a file write (default import)',
      ["import fs from 'node:fs';", 'fs.writeFileSync(p, s);'],
      [1, ['1:fs writeFileSync']],
    ],
    ['a fetch call', ['await fetch(url);'], [2, ['2:fetch']]],
    [
      'a globalThis.fetch call',
      ['await globalThis.fetch(u);'],
      [2, ['2:fetch']],
    ],
    ['a window.fetch call', ['await window.fetch(u);'], [2, ['2:fetch']]],
    [
      'an https import',
      ["import https from 'node:https';"],
      [2, ['2:import node:https']],
    ],
  ])('levels %s', (_label, lines, expected) => {
    expect(summary('src/a.ts', ...lines)).toEqual(expected);
  });

  it('takes the maximum and lists every signal', () => {
    expect(
      summary(
        'src/a.ts',
        "import { rename } from 'fs/promises';",
        'await rename(a, b); await fetch(u);'
      )
    ).toEqual([2, ['2:fetch', '1:fs rename']]);
  });

  it('ignores fs reads and a writeFile not imported from fs', () => {
    expect(
      summary(
        'src/a.ts',
        "import { readFile } from 'node:fs/promises';",
        "import { writeFile } from './mock';",
        'await readFile(p); await writeFile(p);'
      )
    ).toEqual([0, []]);
  });

  it('joins the signals of several files (the MCP tool handlers)', () => {
    const own = signals('src/server.ts', 'x();');
    const handler = signals('src/handlers/run.ts', 'await fetch(u);');
    expect(blastOf([...own, ...handler]).blastSignals).toEqual([
      { level: 2, signal: 'fetch', file: 'src/handlers/run.ts' },
    ]);
  });
});

describe('blast level 3: auth, money or migration', () => {
  it.each([
    [
      'a Prisma create',
      'src/a.ts',
      'await prisma.user.create({ data });',
      '3:prisma create',
    ],
    [
      'a Prisma delete on this.prisma',
      'src/a.ts',
      'await this.prisma.run.delete({ where });',
      '3:prisma delete',
    ],
    [
      'a raw Prisma statement',
      'src/a.ts',
      'await prisma.$executeRaw`DELETE FROM x`;',
      '3:prisma $executeRaw',
    ],
    [
      'a migrations path segment',
      'db/migrations/001.ts',
      'x();',
      '3:path segment migrations',
    ],
    [
      'an auth path segment',
      'src/auth/login.ts',
      'x();',
      '3:path segment auth',
    ],
  ])('finds %s', (_label, path, line, signal) => {
    expect(summary(path, line)).toEqual([3, [signal]]);
  });

  it.each([
    ['a create on another object', 'src/a.ts', 'map.create(x);'],
    ['a Prisma read', 'src/a.ts', 'await prisma.user.findMany();'],
    ['a segment that only contains the word', 'src/authors/x.ts', 'x();'],
  ])('ignores %s', (_label, path, line) => {
    expect(summary(path, line)).toEqual([0, []]);
  });
});
