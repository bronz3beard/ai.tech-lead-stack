import { lex } from '../lex';
import { pythonSignals } from '../python-blast';

const signals = (text: string) =>
  pythonSignals({ file: 'a.py', lexed: lex({ file: 'a.py', text }) }).map(
    (s) => `${s.level} ${s.signal}`
  );

describe('pythonSignals', () => {
  it.each([
    ['open("a.txt", "w")', '1 open for writing'],
    ['open(path, mode="a+")', '1 open for writing'],
    ['open(join(a, b), "wb")', '1 open for writing'],
    ['from pathlib import Path\nPath(p).open("w")', '1 open for writing'],
    ['open(p, f("r", x), mode="w")', '1 open for writing'],
    [
      'from pathlib import Path\np = Path(x)\np.open("w")',
      '1 open for writing',
    ],
    ['from pathlib import Path\np.open(mode="w")', '1 open for writing'],
    ['import io\nio.open(p, "w")', '1 open for writing'],
    ['import gzip\ngzip.open(p, "wb")', '1 open for writing'],
    ['import sys, os as o\no.remove(p)', '1 os.remove'],
    ['from pathlib import Path\nPath(p).unlink()', '1 unlink'],
    ['asyncio.create_subprocess_exec(c)', '2 asyncio.create_subprocess'],
    ['p.write_text(s)', '1 write_text'],
    ['p.write_bytes(b)', '1 write_bytes'],
    ['import os\nos.remove(p)', '1 os.remove'],
    ['from os import rename', '1 os.rename'],
    ['import shutil', '1 import shutil'],
    ['import os as o\no.system(c)', '2 os.system'],
    ['import subprocess', '2 import subprocess'],
    ['from subprocess import run', '2 import subprocess'],
    ['import json, requests', '2 import requests'],
    ['import httpx', '2 import httpx'],
    ['import aiohttp', '2 import aiohttp'],
    ['import urllib.request', '2 import urllib'],
    ['from urllib import request', '2 import urllib'],
    ['import socket', '2 import socket'],
  ])('%s → %s', (text, expected) => {
    expect(signals(text)).toEqual([expected]);
  });

  it.each([
    'open("a.txt")',
    'open("a")',
    'open(p, "rb")',
    'open(p, encoding="w")',
    'open(f(p, "w"))',
    'open(p, x + "w")',
    'open(p, "")',
    'zip.open("a")',
    'from pathlib import Path\nzip.open(name, "w")',
    'reopen(p, "w")',
    'os.remove(p)',
    'items.remove(x)',
    'from urllib.parse import quote',
    '# import subprocess',
    'note = """import subprocess"""',
    'from .requests import x',
  ])('none: %s', (text) => {
    expect(signals(text)).toEqual([]);
  });

  it('stays fast on a hostile 1 MB file', () => {
    const { user } = process.cpuUsage();
    for (const part of [
      'open(',
      'open("w",',
      'import os as ',
      'os.',
      'x.open(',
      'w',
    ])
      signals(`import os\n${part.repeat(1_000_000 / part.length)}`);
    // The time of this process, so that a busy machine does not count.
    expect(process.cpuUsage().user - user).toBeLessThan(4 * 2_000_000);
  });
});
