/**
 * What stands on a function and on its type, and may change what the function
 * is given, what it gives back or how often it runs: `@guarded`,
 * `before_action :limit_size`, `retry_on JSON::ParserError`. The check it
 * stands for is in another file. Pure.
 */
import { around, assignmentIn, topOf } from './language-expressions';
import type { Code, Fn, Syntax } from './language-statements';

/** Marks that do nothing of it: routes, logs, and words for the compiler, the
 * framework or the tests. */
const PLAIN = new RegExp(
  `^(?:${[
    '(?:get|post|put|patch|delete|request)(?:mapping)?|http(?:get|post|put|patch|delete)|route|path|websocket|command|option|argument|tool|scheduled',
    'staticmethod|classmethod|abstractmethod|property|dataclass|over(?:ride|load)|test|fact|theory|asyncio',
    'jvm\\w+|suppress(?:warnings|lint)?|deprecated|obsolete|throws|non_?null|nullable|notnull|composable|serializable',
    'mainactor|observable|published|state|available|discardableresult|objc|sendable|escaping|viewbuilder',
    'main|allow|cfg|derive|inline|must_use',
    'log\\w*|trace\\w*|observe|instrument|timed',
    'service|component|configuration|repository|bean|inject|autowired|singleton|\\w*controller|transactional|async|slf4j|\\w+constructor|\\w*viewmodel|springbootapplication',
    'request(?:body|param)|responsebody|pathvariable|from(?:body|query|route|form|services)',
  ].join('|')})$`,
  'i'
);
/** What a class of Ruby or a module of Elixir may say without a hook. */
const QUIET =
  /^(?:attr_\w+|private\w*|public|protected|module_function|extend|alias\w*|require\w*|import|defstruct|class|module|defmodule)\b/;

const AT = /(?<![\w.)])@([\w.:]+)/g;
const HASH = /#\[\s*([\w:\\]+)/g;
/** C#: `[HttpPost("ask"), Authorize]`, and not the index in `a[i]`. */
const SQUARE = /(?<![\w\])>?]\s{0,3})\[([^[\]]+)\]/g;
const MARKS: Partial<Record<Syntax, RegExp>> = {
  python: AT,
  java: AT,
  kotlin: AT,
  swift: AT,
  dart: AT,
  rust: HASH,
  csharp: SQUARE,
};

/** The names of the marks: `post` of `@app.post("/ask")`. */
function marksIn({ statements, syntax }: Code, i: number): string[] {
  const form = MARKS[syntax];
  if (!form) return [];
  return Array.from(statements[i].text.matchAll(form), (m) => m[1])
    .flatMap((m) => (form === SQUARE ? m.split(/,(?![^(]{0,99}\))/) : [m]))
    .map((m) => /(\w*)\s*$/.exec(m.split('(')[0])![1]);
}

const hooks = new WeakMap<Code, readonly number[]>();
/** What the classes of Ruby and the modules of Elixir say of their functions. */
function hooksIn(code: Code): readonly number[] {
  const { statements, heads, syntax } = code;
  if (!/^(?:ruby|elixir)$/.test(syntax)) return [];
  let known = hooks.get(code);
  if (!known) {
    known = [...statements.keys()].filter((i) => {
      const { text, parent } = statements[i];
      const isInType = /^(?:class|module|defmodule)\b/.test(
        statements[parent]?.text ?? ''
      );
      const isSet = text.startsWith('@') || assignmentIn(text) !== null;
      return isInType && !heads.has(i) && !isSet && !QUIET.test(text);
    });
    hooks.set(code, known);
  }
  return known;
}

/** What was looked at before, or is about something else. */
export type IsKnown = (q: {
  code: Code;
  i: number;
  text: string;
  isOfType: boolean;
}) => boolean;

/** The first statement around a function that may change what it is given,
 * what it gives back or how often it runs. */
export function wrapperOf(q: {
  code: Code;
  fn: Fn;
  isKnown: IsKnown;
}): number | undefined {
  const { code, fn, isKnown } = q;
  const { statements } = code;
  const types = around(statements, fn.index);
  const isOpen = (i: number, isOfType: boolean) =>
    !isKnown({ code, i, text: statements[i].text, isOfType });
  for (const o of [fn.index, ...types])
    for (let i = topOf(statements, o); i <= o; i++) {
      const isPlain = marksIn(code, i).every((m) => PLAIN.test(m));
      if (!isPlain && isOpen(i, o !== fn.index)) return i;
    }
  return hooksIn(code).find(
    (i) => types.includes(statements[i].parent) && isOpen(i, true)
  );
}
