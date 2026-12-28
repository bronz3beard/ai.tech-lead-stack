/**
 * The routes of a server and the requests that a test makes to it. What is
 * behind a route runs only when a request asks for its method and its path, so
 * each form that is not known here is a route, or a request, that fits no other.
 * Syntax only, no file access.
 */
import ts from 'typescript';

import { importsOf, objectKeys, oncePer, unwrap } from './ast';
import { bindingOf, declaredAs } from './classify-provider';
import { findOption, valueOf } from './options';

/** What a route answers, or a request asks for. */
export interface Route {
  /** `POST`, `*` for all; null when it cannot be read. */
  method: string | null;
  /** From the root of the app that it is in; null when it cannot be read. */
  path: string | null;
  /** It answers all paths below it too. */
  isBelow?: boolean;
}

const VERBS = /^(?:get|post|put|patch|delete|del|options|head|all)$/;
const methodOf = (verb: string) =>
  verb === 'all' ? '*' : verb === 'del' ? 'DELETE' : verb.toUpperCase();

/** In the place of a value that is not written in the code. */
const ANY = '\0';
const MAX_PATH = 1_000;
/** The text of a path or an address, with `ANY` in it. */
function textIn(e: ts.Expression | undefined): string {
  if (!e) return ANY;
  const x = valueOf(e);
  if (ts.isStringLiteralLike(x)) return x.text;
  if (ts.isTemplateExpression(x))
    return x.templateSpans.reduce(
      (all, { expression, literal }) =>
        all.length > MAX_PATH ? all : all + textIn(expression) + literal.text,
      x.head.text
    );
  // `new URL('/ask', base)`
  if (ts.isNewExpression(x) && x.expression.getText() === 'URL')
    return textIn(x.arguments?.[0]);
  return ANY;
}
/** `/ask` when the code says all of it, else null. */
const writtenPath = (e: ts.Expression | undefined) => {
  const text = textIn(e);
  return text.includes(ANY) ? null : text;
};
/** The path that a request asks for: after the host, and before a `?`. */
function askedPath(e: ts.Expression | undefined): string | null {
  const [, path] =
    /^(?:https?:\/\/[^/?#]*|\0(?=[/?#]))?([^?#]*)/.exec(textIn(e)) ?? [];
  return path === '' || path?.startsWith('/') ? path : null;
}

const partsOf = (path: string) => path.split('/').filter(Boolean);
/** One path below another; null when one cannot be read. */
export const joined = (before: string | null, after: string | null) =>
  before === null || after === null || before.length + after.length > MAX_PATH
    ? null
    : [before, after]
        .flatMap(partsOf)
        .map((part) => `/${part}`)
        .join('');

/** The route as it is in an app that has it below `base`. */
const below = (base: string | null, route: Route): Route => ({
  ...route,
  path: joined(base, route.path),
});

/** Whether a request surely comes to a route. */
function comesTo(asked: Route, route: Route): boolean {
  if (asked.path === null || asked.method === null) return false;
  if (route.path === null) return false;
  if (route.method !== '*' && route.method !== asked.method) return false;
  const given = partsOf(asked.path);
  const wanted = partsOf(route.path);
  const isBelow = route.isBelow || wanted.at(-1) === '*';
  if (wanted.at(-1) === '*') wanted.pop();
  return (
    (isBelow
      ? given.length >= wanted.length
      : given.length === wanted.length) &&
    wanted.every((part, i) =>
      /^(?::\w+|\{\w+\})$/.test(part) ? true : part === given[i]
    )
  );
}

/** `get` for `app.get`. */
const nameOf = (e: ts.Expression) =>
  ts.isPropertyAccessExpression(e) ? e.name.text : e.getText();

/** The expression that `app.route('/ask').get(ask)` begins with. */
function rootOf(e: ts.Expression): ts.Expression {
  let x = unwrap(e);
  while (ts.isPropertyAccessExpression(x) || ts.isCallExpression(x))
    x = unwrap(x.expression);
  return x;
}
/** What it stands for. */
const madeBy = (e: ts.Expression) => {
  const root = rootOf(e);
  return (ts.isIdentifier(root) && bindingOf(root)) || root;
};
const APP_NAME = /(?:app|router|server|fastify|routes?|express|hono)$/i;
const MAKES_APP =
  /^(?:await\s+)?(?:new\s+)?(?:\w+\.)?(?:express|Router|Hono|OpenAPIHono|[fF]astify|Koa\w*|Elysia|polka|restify|Hapi)\b/;
const isApp = oncePer(
  (e: ts.Expression) =>
    [e, rootOf(e)].some((x) => APP_NAME.test(x.getText())) ||
    MAKES_APP.test(madeBy(e).getText())
);
/** `new Router({ prefix: '/api' })`, `new Hono().basePath('/api')` */
const hasOwnPath = oncePer((e: ts.Expression): boolean => {
  const x = unwrap(e);
  if (ts.isIdentifier(x)) {
    const made = bindingOf(x);
    return !!made && hasOwnPath(made);
  }
  if (ts.isPropertyAccessExpression(x)) return hasOwnPath(x.expression);
  if (!ts.isCallExpression(x) && !ts.isNewExpression(x)) return false;
  const name = nameOf(x.expression);
  return (
    name === 'basePath' ||
    (name !== 'register' &&
      !!x.arguments?.some((a) => objectKeys(a).includes('prefix'))) ||
    hasOwnPath(x.expression)
  );
});

/** The path of `app.route('/ask')` in `app.route('/ask').get(ask).post(tell)`. */
function chainPath(e: ts.Expression): ts.Expression | null {
  for (
    let x = unwrap(e);
    ts.isCallExpression(x) && ts.isPropertyAccessExpression(x.expression);
    x = unwrap(x.expression.expression)
  ) {
    const { text } = x.expression.name;
    if (text === 'route' && x.arguments.length === 1) return x.arguments[0];
    if (!VERBS.test(text)) return null;
  }
  return null;
}

/** An option that is a text: undefined when it is not given, null when it cannot
 * be read. */
function textAt(e: ts.Expression | undefined, name: string) {
  const { value, seen } = findOption(e, name);
  if (!seen) return null;
  return value && writtenPath(value);
}

/** What a call to an app does with one of the things that it gets. */
interface Place {
  /** Only a request that comes to it runs that thing. */
  route?: Route;
  /** Its own routes are below this path. */
  base?: string | null;
}
/** A function that reads the address of a request by itself. */
function readsAddress(n: ts.Node): boolean {
  const own = (ts.isIdentifier(n) && declaredAs(n)) || n;
  return /\burl\b|\bpathname\b|\broutes\b/.test(own.getText());
}

/** `app.use('/api', router)`, `app.route('/api', router)`,
 * `app.register(routes, { prefix: '/api' })` */
function mountOf(
  app: ts.Expression,
  { arguments: args, expression }: ts.CallExpression,
  n: ts.Node
): Place | null {
  const [first, second] = args;
  const at = (written: string | null): Place => {
    const path = hasOwnPath(app) ? null : written;
    const route = { method: '*', path, isBelow: true };
    return { base: path, route: path === '' ? undefined : route };
  };
  if (nameOf(expression) === 'register')
    return n === first && isApp(app)
      ? at(textAt(second, 'prefix') ?? (second ? null : ''))
      : null;
  if (n === first && args.length > 1) return null;
  const given = args.length > 1 ? valueOf(first) : null;
  const isPath =
    !!given &&
    (ts.isStringLiteralLike(given) || ts.isTemplateExpression(given));
  const path = isPath ? writtenPath(given) : '';
  return isApp(app) || path?.startsWith('/') ? at(path) : null;
}

/** What `call` does with `n`, when it is for an app. */
function placeOf(call: ts.CallExpression, n: ts.Node): Place | null {
  const { expression: callee, arguments: args, parent } = call;
  const name = nameOf(callee);
  if (name === 'createServer' || name === 'serve')
    return readsAddress(n) ? { route: { method: '*', path: null } } : null;
  if (!ts.isPropertyAccessExpression(callee)) return null;
  const app = callee.expression;
  const [first, second] = args;
  const route = (method: string | null, path: string | null): Place => ({
    route: { method, path: hasOwnPath(app) ? null : path },
  });
  if (name === 'route' && args.length === 1)
    return ts.isObjectLiteralExpression(first)
      ? route(
          textAt(first, 'method')?.toUpperCase() ?? null,
          textAt(first, 'url') ?? textAt(first, 'path') ?? null
        )
      : null;
  if (/^(?:use|route|register)$/.test(name)) return mountOf(app, call, n);
  if (name === 'on' && args.length > 2 && n !== first && n !== second)
    return isApp(app)
      ? route(writtenPath(first)?.toUpperCase() ?? null, writtenPath(second))
      : null;
  if (!VERBS.test(name)) return null;
  const chain = chainPath(app);
  if (chain) return route(methodOf(name), writtenPath(chain));
  if (n === first) return null;
  const path = writtenPath(first);
  // `cache.get('x', () => …)`, `await api.post('/x', { … })`
  const isRoute =
    isApp(app) ||
    (!!path?.startsWith('/') &&
      !ts.isObjectLiteralExpression(n) &&
      !ts.isAwaitExpression(parent));
  return isRoute && (path === null || /^(?:$|[/*])/.test(path))
    ? route(methodOf(name), path)
    : null;
}

/** What has to be asked for before `node`, which is in `top`, runs. */
export interface Around {
  routes: readonly Route[];
  /** The path that an app has it below. */
  base: string | null;
  /** An app gets it. */
  isGiven: boolean;
}
export function routesAround(node: ts.Node, top: ts.Node): Around {
  let routes: Route[] = [];
  let base: string | null = '';
  let isGiven = false;
  for (let n = node; n !== top; n = n.parent) {
    const { parent: call } = n;
    if (!ts.isCallExpression(call) || n === call.expression) continue;
    const place = placeOf(call, n);
    if (!place) continue;
    const { base: path } = place;
    if (path !== undefined) {
      routes = routes.map((route) => below(path, route));
      base = joined(path, base);
      isGiven = true;
    }
    if (place.route) routes.push(place.route);
  }
  return { routes, base, isGiven };
}

const ASKS_APPS = /^(?:supertest|chai|chai-http|superagent|light-my-request)$/;
/** `request(app)` of a package that makes requests to an app. */
function isAgent(e: ts.Expression): boolean {
  const made = valueOf(e);
  if (!ts.isCallExpression(made) || made.arguments.length === 0) return false;
  const root = rootOf(made);
  const from = ts.isIdentifier(root) && bindingOf(root);
  const loaded = from && /^require\(['"`](.+)['"`]\)$/.exec(from.getText());
  if (loaded) return ASKS_APPS.test(loaded[1]);
  return importsOf(made.getSourceFile()).some(
    ({ specifier, ...ref }) =>
      ASKS_APPS.test(specifier) &&
      [
        ref.defaultName,
        ref.namespace,
        ...ref.named.map((n) => n.local),
      ].includes(root.getText())
  );
}
/** This machine, or a host that the code puts in. */
const IS_NEAR =
  /^(?:https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\0)|\0|\/)/;

/** What a call asks an app for; null when it is no request to one. */
export function requestOf(call: ts.CallExpression): Route | null {
  const { expression: callee, arguments: args } = call;
  const name = nameOf(callee);
  const [first] = args;
  if (!first) return null;
  const from = (
    url: ts.Expression | undefined,
    options: ts.Expression | undefined
  ): Route => {
    const method = textAt(options, 'method');
    return {
      method: method === undefined ? 'GET' : (method?.toUpperCase() ?? null),
      path: askedPath(url),
    };
  };
  if (name === 'inject') {
    const options = args.at(-1)!;
    return ts.isObjectLiteralExpression(valueOf(options))
      ? from(
          findOption(options, 'url').value ?? findOption(options, 'path').value,
          options
        )
      : from(first, undefined);
  }
  const isCalledOn = ts.isPropertyAccessExpression(callee);
  if (isCalledOn && VERBS.test(name))
    return isAgent(callee.expression)
      ? { method: methodOf(name), path: askedPath(first) }
      : null;
  const isFetch = /^(?:globalThis\.|window\.)?fetch$/.test(callee.getText());
  if (!isFetch && !(isCalledOn && /^(?:request|fetch|handle)$/.test(name)))
    return null;
  const made = valueOf(first);
  const [url, options] =
    ts.isNewExpression(made) && made.expression.getText() === 'Request'
      ? (made.arguments ?? [])
      : args;
  return isFetch && !IS_NEAR.test(textIn(url)) ? null : from(url, options);
}

/** Whether each route, in an app that has them below `base`, gets a request. */
export const areAsked = ({
  routes,
  base,
  requests,
}: {
  routes: readonly Route[];
  base: string | null;
  requests: readonly Route[];
}) =>
  routes.every((route) => requests.some((r) => comesTo(r, below(base, route))));
