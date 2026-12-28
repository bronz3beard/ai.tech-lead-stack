/**
 * The functions of the product that a call in Python runs: by what its name
 * stands for, and else by the name of a method alone. Pure.
 */
import { nameIn } from './python-names';
import { addTo, oncePer, type Part, type pythonParts } from './python-parts';
import type { Found, Use } from './python-uses';

const asUse = (root: string, chain: string[]): Use => ({
  root,
  chain,
  isCalled: true,
  isUsed: true,
  within: null,
  at: 0,
});
export const nodeOf = ({ file, name }: Part) => nameIn(file, name);

export function pythonCalled({
  files,
  parts: names,
  isTestSide,
}: {
  files: Iterable<string>;
  parts: ReturnType<typeof pythonParts>;
  isTestSide: (file: string) => boolean;
}) {
  const methods = oncePer((_: null) => {
    const by = new Map<string, Part[]>();
    for (const file of files)
      for (const p of isTestSide(file) ? [] : names.partsIn(file))
        if (p.kind === 'def' && p.block.parent?.kind === 'class')
          addTo(by, p.name, p);
    return by;
  });
  /** The methods of the product with a name. */
  const methodsAs = (name: string) => methods(null).get(name) ?? [];
  /** What a call by a name runs; a class without `__init__` as it is. */
  const calledAs = (part: Part, name: string): Part[] => {
    const [root, ...chain] = name.split('.');
    const { parts, chain: rest } = names.partsFor(part, asUse(root, chain));
    const found = rest.length > 0 ? methodsAs(rest.at(-1)!) : parts;
    return found
      .filter((p) => !isTestSide(p.file))
      .flatMap((p) => {
        const makes = p.kind === 'class' ? names.memberOf(p, '__init__') : [];
        return makes.length > 0 ? makes : p.kind === 'value' ? [] : [p];
      });
  };
  /** The function that another one gets first: `partial(reply, client=fake)`. */
  const firstOf = (part: Part, found: readonly Found[], call: number) => {
    const first = found.find((f) => f.use.at > call);
    return first?.use.within?.at === call && !first.use.isCalled
      ? calledAs(part, [first.use.root, ...first.use.chain].join('.'))
      : [];
  };
  return { methodsAs, calledAs, firstOf };
}
