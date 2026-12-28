/**
 * Answers that an eval writes to a file. Another program or step may judge them
 * when it names that file; when nothing does, they are only kept. Pure.
 */
import ts from 'typescript';

import { functionBehind } from './callees';
import { literalText } from './classify-provider';
import { valueOf } from './options';
import type { Sources } from './trace-client';

/** `writeFileSync`, `fs.appendFile`, `Deno.writeTextFile`, `outputJson`. */
const WRITES =
  /^(?:\w+\.)*(?:write|append|output)(?:Text)?(?:File|Json|JSON)(?:Sync)?$/;

/** `results.json` for `join(dir, 'results.json')` and for a `const` with it; null
 * when the name is not written out. */
function nameIn(path: ts.Expression | undefined, steps = 5): string | null {
  if (!path || steps === 0) return null;
  const e = valueOf(path);
  const text = literalText(e);
  if (text !== null) return text.split('/').at(-1) || null;
  if (ts.isNewExpression(e)) return nameIn(e.arguments?.[0], steps - 1);
  const isJoined =
    ts.isCallExpression(e) &&
    /^(?:path\.)?(?:posix\.)?(?:join|resolve)$/.test(e.expression.getText());
  return isJoined ? nameIn(e.arguments.at(-1), steps - 1) : null;
}

/** The path that a call writes to; undefined for every other call. */
function writesTo(call: ts.Node, sources: Sources) {
  if (!ts.isCallExpression(call)) return undefined;
  const { expression: callee } = call;
  if (ts.isPropertyAccessExpression(callee) && callee.name.text === 'write') {
    // `const out = createWriteStream('answers.jsonl'); out.write(…)`
    const stream = valueOf(callee.expression);
    return ts.isCallExpression(stream) &&
      /^(?:\w+\.)?createWriteStream$/.test(stream.expression.getText())
      ? stream.arguments[0]
      : undefined;
  }
  const isOwn = functionBehind(callee, sources);
  return WRITES.test(callee.getText()) && !isOwn
    ? call.arguments[0]
    : undefined;
}

/** Whether a call writes to a file that no other code, script or step names. */
export function keptAnswers({
  sources,
  texts,
}: {
  sources: Sources;
  /** The scripts, the shell files and the steps. */
  texts: readonly string[];
}): (call: ts.Node) => boolean {
  /** Each word → the code file that it is in; null for several, or a step. */
  let files: Map<string, string | null> | undefined;
  const readAll = () => {
    const out = new Map<string, string | null>();
    const add = (text: string, file: string | null) => {
      for (const word of new Set(text.match(/[\w.-]+/g)))
        out.set(word, out.has(word) ? null : file);
    };
    for (const [file, sf] of sources) add(sf.text, file);
    for (const text of texts) add(text, null);
    return out;
  };
  return (call) => {
    const name = nameIn(writesTo(call, sources));
    if (!name || /[^\w.-]/.test(name)) return false;
    files ??= readAll();
    return files.get(name) === call.getSourceFile().fileName;
  };
}
