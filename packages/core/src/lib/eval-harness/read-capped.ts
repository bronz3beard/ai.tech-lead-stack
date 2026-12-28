/**
 * Reads the files that are not parsed, within a size cap per file and one for
 * the whole run, so a generated file or a data dump cannot stall it. Every
 * file left out is named with the reason. Async I/O only.
 */
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

const MAX_FILE_BYTES = 1_000_000;
const MAX_TOTAL_BYTES = 50_000_000;

export async function readCapped({
  root,
  files,
  maxFileBytes = MAX_FILE_BYTES,
  maxTotalBytes = MAX_TOTAL_BYTES,
}: {
  root: string;
  files: readonly string[];
  maxFileBytes?: number;
  maxTotalBytes?: number;
}): Promise<{
  texts: { file: string; text: string }[];
  /** Why each file left out was not read. */
  skipped: string[];
}> {
  const texts: { file: string; text: string }[] = [];
  const skipped: string[] = [];
  let total = 0;
  for (const file of files) {
    const full = path.join(root, file);
    try {
      const { size } = await stat(full);
      if (size > maxFileBytes) {
        skipped.push(`${file}: not read (over ${maxFileBytes} bytes)`);
        continue;
      }
      if (total + size > maxTotalBytes) {
        skipped.push(`${file}: not read (run cap of ${maxTotalBytes} bytes)`);
        continue;
      }
      total += size;
      const text = await readFile(full, 'utf8');
      if (text.includes('\0')) skipped.push(`${file}: not read (binary)`);
      // Some editors put a byte order mark before the first letter.
      else texts.push({ file, text: text.replace(/^\uFEFF/, '') });
    } catch (error) {
      skipped.push(
        `${file}: not read (${(error as NodeJS.ErrnoException).code})`
      );
    }
  }
  return { texts, skipped };
}

/** The files that are not parsed, code first, then tests, under one cap. */
export async function readUnparsed({
  root,
  unparsed,
  unparsedTests,
}: {
  root: string;
  unparsed: readonly string[];
  unparsedTests: readonly string[];
}) {
  const files = [...unparsed, ...unparsedTests];
  const { texts, skipped } = await readCapped({ root, files });
  const read = new Set(texts.map((t) => t.file));
  const tests = new Set(unparsedTests);
  return {
    code: texts.filter((t) => !tests.has(t.file)),
    tests: texts.filter((t) => tests.has(t.file)),
    unread: files.filter((f) => !read.has(f)),
    skipped,
  };
}
