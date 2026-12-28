import { reaches } from '../import-graph';
import { lex } from '../lex';
import { pythonGraph } from '../python-imports';

const build = (files: Record<string, string>, projects: string[] = []) =>
  pythonGraph({
    files: Object.entries(files).map(([file, text]) => ({
      file,
      lexed: lex({ file, text }),
    })),
    projects,
  });
/** What `from.py`-like file `a` leads to, and whether it is unresolved. */
const of = (
  a: string,
  text: string,
  others: string[],
  projects: string[] = []
) => {
  const files = Object.fromEntries(others.map((f) => [f, '']));
  const { graph, unresolved } = build({ ...files, [a]: text }, projects);
  return [graph.get(a), unresolved.has(a)];
};

describe('pythonGraph', () => {
  it.each<[string, string, string, string[], string[], boolean]>([
    ['import a.b', 'x.py', 'import a.b', ['a/b.py'], ['a/b.py'], false],
    [
      'import a, b as c',
      'x.py',
      'import a, b as c',
      ['a.py', 'b.py'],
      ['a.py', 'b.py'],
      false,
    ],
    [
      'from a import a module and a name',
      'x.py',
      'from a import b, NAME',
      ['a/__init__.py', 'a/b.py'],
      ['a/__init__.py', 'a/b.py'],
      false,
    ],
    [
      'from.a import x',
      'p/y.py',
      'from.a import x',
      ['p/a.py'],
      ['p/a.py'],
      false,
    ],
    [
      'a name that ends in import',
      'x.py',
      'from data_import.client import ask',
      ['data_import/client.py'],
      ['data_import/client.py'],
      false,
    ],
    [
      'a module named import_x',
      'x.py',
      'from import_x import importer',
      ['import_x.py'],
      ['import_x.py'],
      false,
    ],
    [
      'from . import x',
      'p/y.py',
      'from . import x',
      ['p/x.py'],
      ['p/x.py'],
      false,
    ],
    [
      'from ..p import y',
      'q/r/x.py',
      'from ..p import y',
      ['q/p.py'],
      ['q/p.py'],
      false,
    ],
    [
      'brackets over lines, with a comment',
      'x.py',
      'from a import (\n  b,  # from c import d\n  e,\n)',
      ['a/b.py', 'a/e.py', 'c.py'],
      ['a/b.py', 'a/e.py'],
      false,
    ],
    ['a backslash', 'x.py', 'from a \\\n  import b', ['a.py'], ['a.py'], false],
    [
      'a backslash, CRLF',
      'x.py',
      'from a import \\\r\n  b',
      ['a/b.py'],
      ['a/b.py'],
      false,
    ],
    [
      'after try:',
      'x.py',
      'try: import a\nexcept ImportError: import b',
      ['a.py', 'b.py'],
      ['a.py', 'b.py'],
      false,
    ],
    [
      'a docstring and a comment',
      'x.py',
      '"""\nimport a\n"""\n# import a\n',
      ['a.py'],
      [],
      false,
    ],
    ['another package', 'x.py', 'import json, openai', ['a.py'], [], false],
    [
      'a module of the src folder',
      'x.py',
      'import a',
      ['src/a.py'],
      ['src/a.py'],
      false,
    ],
    [
      'a module in two places',
      'x.py',
      'import a',
      ['a.py', 'src/a.py'],
      [],
      true,
    ],
    [
      'a local module not found',
      'x.py',
      'import util',
      ['svc/util.py'],
      [],
      true,
    ],
    ['a missing submodule', 'x.py', 'import a.gone', ['a/b.py'], [], true],
    [
      'a relative import above the root',
      'x.py',
      'from .. import a',
      ['a.py'],
      [],
      true,
    ],
    ['__import__', 'x.py', '__import__(name)', ['a.py'], [], true],
  ])('%s', (_label, file, text, others, to, unresolved) => {
    expect(of(file, text, others)).toEqual([to, unresolved]);
  });

  it('looks in each project folder and its src', () => {
    expect(
      of('t.py', 'import a, b', ['svc/a.py', 'svc/src/b.py'], ['svc'])
    ).toEqual([['svc/a.py', 'svc/src/b.py'], false]);
  });

  it('works with `reaches`, also in a cycle', () => {
    const { graph } = build({
      'a.py': 'import b',
      'b.py': 'import a, c',
      'c.py': '',
    });
    expect(reaches({ graph, from: 'a.py', to: 'c.py' })).toBe(true);
    expect(reaches({ graph, from: 'c.py', to: 'a.py' })).toBe(false);
  });

  it('stays fast on a hostile 1 MB file', () => {
    const { user } = process.cpuUsage();
    for (const part of [
      'import ',
      'from . ',
      ': ',
      '(\n',
      'a.',
      'from a import b,',
      'x',
    ])
      of('x.py', part.repeat(1_000_000 / part.length), []);
    for (const middle of [' ', '.', 'i', 'a.', '. '])
      of('x.py', `from ${middle.repeat(1_000_000 / middle.length)}x`, []);
    // The time of this process, so that a busy machine does not count.
    expect(process.cpuUsage().user - user).toBeLessThan(12 * 8_000_000);
  });
});
