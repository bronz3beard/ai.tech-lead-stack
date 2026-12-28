/**
 * Answers that an eval writes to a file. Another program or step may judge them
 * when it names that file; when nothing does, they are only kept. Pure.
 */
import ts from 'typescript';

import { valueOf } from './options';
import { lastIn, nameIn, pathUses } from './path-uses';
import type { Sources } from './trace-client';

/** What does not look at what is in a file: `writeFileSync`, `outputJson`. */
const LEAVES =
  /^(?:write|append|output|createWrite|mkdir|ensure|exists|access|stat|rm|unlink|remove|log$|info$|warn$|error$|dirname$|basename$)/;

/** The path that a call gets, or that its stream writes to. */
function writesTo(call: ts.Node) {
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
  return call.arguments[0];
}

/** Whether a call writes to a file, or into a folder, that no code, script or
 * step names for anything else. */
export function keptAnswers({
  sources,
  texts,
}: {
  sources: Sources;
  /** The scripts, the shell files and the steps. */
  texts: readonly string[];
}): (call: ts.Node) => boolean {
  let named: Set<string> | undefined;
  const readAll = () => {
    const uses = [...sources.values()].flatMap((sf) => [...pathUses(sf)]);
    const read = uses.filter(([, all]) =>
      all.some((by) => !by || !LEAVES.test(by))
    );
    const words = texts.flatMap((text) => text.match(/[\w./*-]+/g) ?? []);
    return new Set([
      ...read.map(([name]) => name),
      ...words.map((word) => lastIn(word)!),
    ]);
  };
  return (call) => {
    const name = nameIn(writesTo(call));
    if (!name) return false;
    named ??= readAll();
    return !named.has(name);
  };
}
