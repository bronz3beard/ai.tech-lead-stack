/**
 * A client that the code around a call does not build itself: one that comes in
 * as a parameter or a field, or that a variable gets later. Its package is known
 * from its type, when that is the SDK's own class, or from the clients that it
 * may be. Where such a client points to is mostly not. TypeScript AST only,
 * pure.
 */
import ts from 'typescript';

import { type ParsedSdk } from '../stack/ai-rules';
import { oncePer, unwrap } from './ast';
import { fieldOf, fieldValuesOf } from './class-fields';
import { memberTypes, typeOf } from './schemas';
import {
  type Client,
  clientOf,
  importOf,
  originOf,
  sdkOf,
  type Sources,
} from './trace-client';
import {
  defaultOf,
  historyOf,
  isEmpty,
  isPartSet,
  writtenAt,
} from './variables';

const isThis = (e: ts.Expression) => e.kind === ts.SyntaxKind.ThisKeyword;

/** The type that a name, a field or a part of a typed object is written with. */
function typeAt(x: ts.Expression): ts.TypeNode | undefined {
  if (ts.isIdentifier(x)) return typeOf(x);
  if (!ts.isPropertyAccessExpression(x)) return undefined;
  if (isThis(x.expression)) return fieldOf(x)?.type;
  const type = typeAt(unwrap(x.expression));
  return type && memberTypes(type).get(x.name.text);
}

const NOTHING = /^(?:null|undefined)$/;
/** The SDK whose own class a type is, also `OpenAI | AzureOpenAI | undefined`. */
function sdkOfType(type: ts.TypeNode): ParsedSdk | undefined {
  if (ts.isUnionTypeNode(type)) {
    const some = type.types.filter((t) => !NOTHING.test(t.getText()));
    const sdks = new Set(some.map(sdkOfType));
    return sdks.size === 1 ? [...sdks][0] : undefined;
  }
  if (!ts.isTypeReferenceNode(type)) return undefined;
  const from = importOf(type.getSourceFile(), type.typeName.getText());
  const sdk = from ? sdkOf(from.ref.specifier) : undefined;
  return from && sdk?.clients.includes(from.name) ? sdk : undefined;
}

/** A value that is there but cannot be seen: a part of an object. */
const UNSEEN = undefined;
/** The values that `x` may have in this code, whether it may also get one from
 * outside, and whether each is written for a case of its own. */
function valuesAt(x: ts.Expression): {
  values: readonly (ts.Expression | typeof UNSEEN)[];
  isOpen: boolean;
  isChoice?: true;
} {
  if (ts.isIdentifier(x)) {
    const { read, values } = historyOf(x);
    const first = defaultOf(x);
    const at = writtenAt(x);
    const isOpen = !!at && ts.isParameter(at.parent);
    const isPart = !isOpen && !!at && !ts.isIdentifier(at);
    return {
      values: [
        ...(first ? [first] : []),
        ...values,
        ...(isPart || read.some(isPartSet) ? [UNSEEN] : []),
      ],
      isOpen,
    };
  }
  if (ts.isPropertyAccessExpression(x) && isThis(x.expression)) {
    const field = fieldOf(x);
    const isOpen = !!field && ts.isParameter(field);
    return { values: fieldValuesOf(x), isOpen };
  }
  const isOpen = false;
  if (ts.isConditionalExpression(x))
    return { values: [x.whenTrue, x.whenFalse], isOpen, isChoice: true };
  const isEither =
    ts.isBinaryExpression(x) &&
    /^(?:\?\?|\|\|)$/.test(x.operatorToken.getText());
  return isEither
    ? { values: [x.left, x.right], isOpen, isChoice: true }
    : { values: [], isOpen };
}

const found = oncePer((_: Sources) => new Map<ts.Node, Client | null>());
/** The client behind `e`: the one that the code gives it, or one of which only
 * the package is known (`isGiven`). Null when not even that can be told. */
export function givenClient(
  e: ts.Expression,
  sources: Sources,
  steps = 8
): Client | null {
  const x = unwrap(e);
  const name = ts.isIdentifier(x) ? writtenAt(x) : undefined;
  const at = name && ts.isIdentifier(name) ? name : x;
  const all = found(sources);
  const known = all.get(at);
  if (known !== undefined) return known;
  if (steps === 0) return null;
  // One that is made from itself is not read again.
  all.set(at, null);
  const client = read(x, sources, steps);
  all.set(at, client);
  return client;
}
function read(x: ts.Expression, sources: Sources, steps: number) {
  const sf = x.getSourceFile();
  const file = sf.fileName;
  const origin = originOf({ node: x, sf, sources, hops: 1 });
  const own = clientOf({ origin, file, sources });
  if (own) return own === 'other' ? null : own;
  const type = typeAt(x);
  const typed = type && sdkOfType(type);
  const { values, isOpen, isChoice } = valuesAt(x);
  const some = values.filter((v) => !v || !isEmpty(v));
  const all = some.map((v) => (v ? givenClient(v, sources, steps - 1) : null));
  // `isTest ? fake : new OpenAI()` is a client on one way: that is enough.
  const clients = isChoice ? all.filter((c) => c !== null) : all;
  const [first] = clients;
  const isOne = clients.every((c) => c && c.sdk === first?.sdk);
  if (first && all.length === 1 && !isOpen) return first;
  const sdk = typed ?? (isOne ? first?.sdk : undefined);
  return sdk ? { sdk, created: null, isGiven: true as const, file } : null;
}
