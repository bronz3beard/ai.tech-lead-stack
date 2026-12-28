/**
 * Whether a value surely is a schema: built with zod, in this file or in one it
 * imports, or typed as one. A `parse` of anything else may check nothing.
 * TypeScript AST only, pure.
 */
import ts from 'typescript';

import { oncePer, unwrap } from './ast';
import { functionBehind, returnsOf, valuesOf } from './callees';
import { nameOf } from './checks';
import { declarationOf, literalText, namesIn } from './classify-provider';
import { findOption, optionAt, valueOf } from './options';
import {
  importOf,
  isPackage,
  namespaceValue,
  originOf,
  type Sources,
  specifierOf,
} from './trace-client';
import { writtenAt } from './variables';

/** The methods of a schema that check a value. */
export const SCHEMA_CHECKS = new Set([
  'parse',
  'safeParse',
  'parseAsync',
  'safeParseAsync',
]);

/** `zod`, `zod/v4`, `astro/zod`, `@hono/zod-openapi`, `drizzle-zod`. */
const ZOD = /(?:^|[/-])zod(?:$|[/-])/;
const VALIBOT = /^valibot$/;
const isFrom = (library: RegExp, specifier = '') =>
  library.test(specifier) && isPackage(specifier);
/** They take any value. */
const TAKES_ALL = /^(?:any|unknown|custom)$/;

/** `z`, `z.coerce`: a name of the library, or a part of it. */
function isOf(library: RegExp, e: ts.Expression): boolean {
  let root = unwrap(e);
  while (ts.isPropertyAccessExpression(root)) root = unwrap(root.expression);
  return (
    ts.isIdentifier(root) &&
    declarationOf(root) === undefined &&
    isFrom(library, specifierOf(root))
  );
}

/** The parts of `{ schema: ZodType }`, or of a type with a name of the file. */
function membersOf(type: ts.TypeNode): readonly ts.TypeElement[] {
  if (ts.isTypeLiteralNode(type)) return type.members;
  if (!ts.isTypeReferenceNode(type)) return [];
  const own = type
    .getSourceFile()
    .statements.find(
      (s) =>
        (ts.isInterfaceDeclaration(s) || ts.isTypeAliasDeclaration(s)) &&
        s.name.text === type.typeName.getText()
    );
  if (!own) return [];
  if (ts.isInterfaceDeclaration(own)) return own.members;
  const { type: is } = own as ts.TypeAliasDeclaration;
  return ts.isTypeLiteralNode(is) ? is.members : [];
}
/** The type of each part, by its name. */
export const memberTypes = oncePer(
  (type: ts.TypeNode): ReadonlyMap<string | undefined, ts.TypeNode> =>
    new Map(
      membersOf(type).flatMap((m) =>
        ts.isPropertySignature(m) && m.type ? [[m.name.getText(), m.type]] : []
      )
    )
);

/** The type that a name is written with: of a variable or a parameter, or its
 * part of `{ schema }: { schema: ZodType }`. */
export function typeOf(id: ts.Identifier): ts.TypeNode | undefined {
  const name = writtenAt(id);
  const owner = name?.parent;
  const isTyped =
    owner && (ts.isParameter(owner) || ts.isVariableDeclaration(owner));
  if (!name || !isTyped || !owner.type) return undefined;
  if (ts.isIdentifier(name)) return owner.type;
  const part = name.elements.find(
    (e) => ts.isBindingElement(e) && namesIn(e.name).includes(id.text)
  ) as ts.BindingElement | undefined;
  const key = (part?.propertyName ?? part?.name)?.getText();
  return memberTypes(owner.type).get(key);
}

/** `z.ZodType<T>`, `ZodSchema`, and `S` of `<S extends z.ZodTypeAny>`. */
function isSchemaType(type: ts.TypeNode | undefined): boolean {
  if (!type || !ts.isTypeReferenceNode(type)) return false;
  const { typeName: name } = type;
  if (!ts.isIdentifier(name)) {
    const { left, right } = name;
    return (
      ts.isIdentifier(left) &&
      right.text.startsWith('Zod') &&
      isFrom(ZOD, specifierOf(left))
    );
  }
  for (let n: ts.Node | undefined = type; n; n = n.parent) {
    const own =
      ts.isFunctionLike(n) || ts.isClassLike(n) ? (n.typeParameters ?? []) : [];
    const parameter = own.find((t) => t.name.text === name.text);
    if (parameter) return isSchemaType(parameter.constraint);
  }
  const from = importOf(type.getSourceFile(), name.text);
  return (
    !!from && from.name.startsWith('Zod') && isFrom(ZOD, from.ref.specifier)
  );
}

interface Asked {
  e: ts.Expression;
  sources: Sources;
}

/** What `e` stands for, through names, imports and the parts of an object. */
export function builtBy({ e, sources }: Asked): ts.Expression | undefined {
  const node = unwrap(e);
  const sf = node.getSourceFile();
  const origin = originOf({ node, sf, sources, hops: 3, isWide: true });
  if (!origin || !('node' in origin)) return undefined;
  const { node: x } = origin;
  if (!ts.isPropertyAccessExpression(x)) return x;
  const of = unwrap(x.expression);
  return (
    findOption(of, x.name.text).value ??
    (ts.isIdentifier(of) ? namespaceValue(of, x.name.text, sources) : null) ??
    x
  );
}

/** `any`: it takes every value (`z.unknown().nullable()`); `text`: every text
 * (`z.string()`); null: not known to be a schema. */
type Kind = 'shape' | 'any' | 'text' | null;
function kindOf(asked: Asked, steps = 8): Kind {
  const x = unwrap(asked.e);
  if (steps === 0) return null;
  if (ts.isIdentifier(x) && isSchemaType(typeOf(x))) return 'shape';
  const made = builtBy(asked);
  if (!made) return null;
  const next = (e: ts.Expression) => kindOf({ ...asked, e }, steps - 1);
  /** The kind of all of them, when it is the same. */
  const common = (all: readonly (ts.Node | undefined)[]): Kind => {
    const kinds = new Set(
      all.map((e) => (e && ts.isExpression(e) ? next(e) : null))
    );
    return kinds.size === 1 ? [...kinds][0] : null;
  };
  if (ts.isConditionalExpression(made))
    return common([made.whenTrue, made.whenFalse]);
  // `SCHEMAS[kind]`, `TOOLS[name].schema`, `S.shape.id`
  if (ts.isElementAccessExpression(made))
    return common(valuesOf(made.expression));
  if (ts.isPropertyAccessExpression(made)) {
    const map = builtBy({ ...asked, e: made.expression });
    return map && ts.isElementAccessExpression(map)
      ? common(
          valuesOf(map.expression).map((v) =>
            ts.isExpression(v) ? findOption(v, made.name.text).value : undefined
          )
        )
      : next(made.expression);
  }
  if (!ts.isCallExpression(made)) return made === x ? null : next(made);
  const f = unwrap(made.expression);
  if (isOf(ZOD, f)) {
    if (TAKES_ALL.test(nameOf(f))) return 'any';
    return nameOf(f) === 'string' ? 'text' : 'shape';
  }
  if (!ts.isPropertyAccessExpression(f) || SCHEMA_CHECKS.has(f.name.text))
    return null;
  // `z.string().email()` asks for more than a text.
  const kind = next(f.expression);
  return kind === 'text' ? 'shape' : kind;
}

const known = oncePer((_: Sources) => new Map<ts.Node, Kind>());
/** One schema may check many values: it is read once. */
function kindOnce(asked: Asked): Kind {
  const e = unwrap(asked.e);
  const name = ts.isIdentifier(e) ? writtenAt(e) : undefined;
  const at = name && ts.isIdentifier(name) ? name : e;
  const kinds = known(asked.sources);
  const kind = kinds.get(at) ?? kindOf(asked);
  kinds.set(at, kind);
  return kind;
}

/** Whether an error in `fn` may come out of it: a `throw`, or the `parse` of a
 * schema, that no `catch` there gets. */
function mayThrow(fn: ts.FunctionLikeDeclaration, sources: Sources): boolean {
  const todo: ts.Node[] = [fn.body!];
  for (let n = todo.pop(); n; n = todo.pop()) {
    if (
      ts.isThrowStatement(n) ||
      (ts.isCallExpression(n) &&
        nameOf(n.expression).startsWith('parse') &&
        checkedBy(n, sources))
    )
      return true;
    const caught =
      ts.isTryStatement(n) && n.catchClause ? n.tryBlock : undefined;
    ts.forEachChild(n, (c) => {
      if (c !== caught && !ts.isFunctionLike(c)) todo.push(c);
    });
  }
  return false;
}

/** Whether what a `validate` gives always is `success: true`. */
function isYes({ e, sources }: Asked, steps: number): boolean {
  const x = valueOf(e);
  if (steps === 0) return false;
  if (ts.isConditionalExpression(x))
    return [x.whenTrue, x.whenFalse].every((b) =>
      isYes({ e: b, sources }, steps - 1)
    );
  if (ts.isCallExpression(x))
    return neverSaysNo({ e: x.expression, sources }, steps - 1);
  const { value } = findOption(x, 'success');
  return !!value && valueOf(value).kind === ts.SyntaxKind.TrueKeyword;
}

const answers = oncePer((_: Sources) => new Map<ts.Node, boolean>());
/** Whether a `validate` lets every value pass, on every way out of it. */
function neverSaysNo({ e, sources }: Asked, steps = 8): boolean {
  const fn = functionBehind(e, sources);
  if (!fn) return false;
  const all = answers(sources);
  const known = all.get(fn);
  if (known !== undefined) return known;
  // One that calls itself is not read again.
  all.set(fn, false);
  const ends = returnsOf(fn);
  const isOpen =
    ends.length > 0 &&
    ends.every((end) => isYes({ e: end, sources }, steps)) &&
    !mayThrow(fn, sources);
  all.set(fn, isOpen);
  return isOpen;
}

/** Whether a schema of the AI SDK may take every value, so that it checks
 * nothing. `jsonSchema(…)` only tells the model the shape: the answer is checked
 * by the `validate` in its options, when there is one that can say no. */
export function mayTakeAll(asked: Asked, steps = 8): boolean {
  if (kindOnce(asked) === 'any') return true;
  const made = steps > 0 ? builtBy(asked) : undefined;
  if (made && ts.isConditionalExpression(made))
    return [made.whenTrue, made.whenFalse].some((e) =>
      mayTakeAll({ ...asked, e }, steps - 1)
    );
  if (
    !made ||
    !ts.isCallExpression(made) ||
    nameOf(made.expression) !== 'jsonSchema'
  )
    return false;
  const validate = optionAt(made.arguments[1], 'validate');
  const by = validate && valueOf(validate);
  // `strict ? check : takeAll`
  const all =
    by && ts.isConditionalExpression(by) ? [by.whenTrue, by.whenFalse] : [by];
  return all.some((e) => !e || neverSaysNo({ ...asked, e }));
}

/** Whether a `json_schema` format of OpenAI may be no more than a hint: the
 * answer surely follows only one with `strict: true`. The helpers of its
 * package (`zodResponseFormat`, `zodTextFormat`) always set that. */
export function mayBeLoose(asked: Asked, steps = 8): boolean {
  const made = steps > 0 ? builtBy(asked) : undefined;
  if (made && ts.isConditionalExpression(made))
    return [made.whenTrue, made.whenFalse].some((e) =>
      mayBeLoose({ ...asked, e }, steps - 1)
    );
  if (!made) return true;
  if (!ts.isObjectLiteralExpression(made)) return false;
  // `response_format` has the schema one level down, `text.format` has not.
  const inner = optionAt(made, 'json_schema');
  const type = optionAt(made, 'type');
  if (!inner && (!type || literalText(valueOf(type)) !== 'json_schema'))
    return false;
  const at = inner ? builtBy({ ...asked, e: inner }) : made;
  const { value, seen } = findOption(at, 'strict');
  return !(seen && value && valueOf(value).kind === ts.SyntaxKind.TrueKeyword);
}

/** What a schema check gets: `S.parse(x)`, `v.parse(S, x)` of valibot or
 * `z.parse(S, x)`; undefined where no schema surely checks it. `isText`: the
 * value is a text, so that `z.string()` says nothing about it. */
export function checkedBy(
  call: ts.CallExpression,
  sources: Sources,
  isText = false
): ts.Expression | undefined {
  const f = unwrap(call.expression);
  if (!SCHEMA_CHECKS.has(nameOf(f))) return undefined;
  const [first, second] = call.arguments;
  if (isOf(VALIBOT, f)) {
    const made = first && builtBy({ e: first, sources });
    const isAny =
      made &&
      ts.isCallExpression(made) &&
      TAKES_ALL.test(nameOf(made.expression));
    return isAny ? undefined : second;
  }
  const e = second && isOf(ZOD, f) ? first : null;
  const schema = e ?? (ts.isPropertyAccessExpression(f) ? f.expression : null);
  const kind = schema && kindOnce({ e: schema, sources });
  if (kind !== 'shape' && (kind !== 'text' || isText)) return undefined;
  return e ? second : first;
}
