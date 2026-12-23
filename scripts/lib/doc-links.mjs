// How the docs name a file of this repository: as a link, the first time each
// "##" section names it. docs-links.test.mjs holds the docs to it.
import path from 'node:path';

// Only paths that can mean nothing else. `.ai/…`, `.agents/…`, `.github/…`
// and `AGENTS.md` are left out: the docs often mean the reader's own project.
const REPO_PATH =
  /`((?:docs|packages|apps|scripts|templates)\/[\w@.()[\]/-]+|install\.sh|\.env\.example)`/g;
const LINK = /\[(?:[^[\]]|\[[^\]]*\])*\]\(((?:[^()\s]|\([^()\s]*\))+)\)/g;

const blank = (text) => text.replace(/[^\n]/g, ' ');
/** The text with code blocks, comments and headings blanked; same length. */
const prose = (markdown) =>
  markdown
    .replace(/^( *)(```|~~~)[\s\S]*?^\1\2 *$/gm, blank)
    .replace(/<!--[\s\S]*?-->/g, blank)
    .replace(/^#{1,6} .*$/gm, (line) =>
      line.startsWith('## ') ? `## ${blank(line.slice(3))}` : blank(line)
    );

/** Every relative link in a doc, as a path from the repository root. */
export function relativeLinks(file, markdown) {
  return [...prose(markdown).matchAll(LINK)]
    .map((match) => ({ target: match[1], index: match.index }))
    .filter(({ target }) => !/^([a-z]+:|#|\/)/i.test(target))
    .map(({ target, index }) => ({
      index,
      path: path.posix
        .join(path.posix.dirname(file), decodeURI(target.split('#')[0]))
        .replace(/\/$/, ''),
    }));
}

/** Files of this repository that a section names but never links. */
export function unlinkedFiles({ file, markdown, exists }) {
  const text = prose(markdown);
  const links = relativeLinks(file, markdown);
  const unlinked = [];
  let start = 0;
  for (const section of text.split(/^(?=## )/m)) {
    const end = start + section.length;
    const seen = new Set(
      links.filter((l) => l.index >= start && l.index < end).map((l) => l.path)
    );
    const plain = section.replace(LINK, blank);
    for (const match of plain.matchAll(REPO_PATH)) {
      const name = match[1].replace(/\/$/, '');
      if (name === file || seen.has(name) || !exists(name)) continue;
      seen.add(name);
      unlinked.push({ name, index: start + match.index, text: match[0] });
    }
    start = end;
  }
  return unlinked;
}
