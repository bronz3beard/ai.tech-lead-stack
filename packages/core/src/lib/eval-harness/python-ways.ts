/**
 * Whether a Python test surely comes to a call. It is followed from the lines of
 * the test that run in any case, through helpers and fixtures, to the functions,
 * classes and values that these use, and on through the product. No condition is
 * read there, but a method counts only when its class is used and its name is
 * asked for, and a function that waits for a request only when the test asks for
 * its address. What is not proven is a no. Pure.
 */
import path from 'node:path';

import { pythonAnswers } from './python-answers';
import type { Block, Line } from './python-blocks';
import { pythonCalled } from './python-called';
import { pythonClaims } from './python-claims';
import { pythonFilled } from './python-filled';
import { type Followed, pythonFollow, SELF } from './python-follow';
import { pythonGiven } from './python-given';
import { pythonGuards } from './python-guards';
import { productSettings } from './python-product-settings';
import { pythonRaises } from './python-raises';
import { pythonRequests } from './python-requests';
import { pythonStandIns } from './python-stand-ins';
import { pythonSwitches } from './python-switches';
import { type PythonGraph, pythonImports } from './python-imports';
import { IMPORT, nameIn, setBy } from './python-names';
import type { Nothing } from './python-nothing';
import {
  addTo,
  oncePer,
  type Part,
  pythonParts,
  type ReadFile,
} from './python-parts';
import {
  type Flow,
  flowOf,
  type Mode,
  nextSign,
  type Use,
  usesIn,
  withoutTypes,
} from './python-uses';
import { givesYesNo, type Judged, type Kind } from './python-weak';

/** An AI call: its file and 1-based line. */
export interface Call {
  file: string;
  line: number;
  /** `chat.completions.create`; `endpoint` for an address, which something else
   * has to use. */
  callee?: string;
}
/** A function that runs when something asks for its address or its name. */
interface Waiting {
  part: Part;
  /** `post` of `@router.post("/ask")` */
  how: string;
  address: string;
  /** What Django calls the address: `name="ask"`. */
  name?: string;
  /** Whether Django lets nobody there without a login. */
  isClosed?: boolean;
  /** Where the address stands, when a line gives it with the function. */
  at?: number;
  /** All that wait at the same place. */
  among: readonly Waiting[];
}
/** A member that something asks for: of any object, or only of those of a class,
 * as in `self.ask()` and `Asker().ask()`. */
interface Ask {
  name: string;
  of: Part | null;
  /** Whether the product asks it of an object that it may get from the test. */
  isOpen?: boolean;
}
const ofAny = (names: readonly string[]): Ask[] =>
  names.map((name) => ({ name, of: null }));
/** What a part uses when it runs. */
interface Used {
  parts: Part[];
  /** The members that it calls or gives on, and all that it names. */
  asked: Ask[];
  read: Ask[];
  fixtures: string[];
  /** The texts in it: a test may ask for an address by one of them. */
  said: string[];
  /** The same for the requests of which is known what they send. */
  requests: { text: string; sent: Map<string, Nothing> }[];
  waiting: Waiting[];
}
const noUse = (): Used => ({
  parts: [],
  asked: [],
  read: [],
  fixtures: [],
  said: [],
  requests: [],
  waiting: [],
});

/** What ran. */
interface Run {
  seen: ReadonlySet<Part>;
  classes: readonly Part[];
  waiting: ReadonlySet<Waiting>;
  read: ReadonlyMap<string, unknown>;
}

/** The tests of a file are followed no further. */
const MAX_STEPS = 3_000_000;
/** Nor are the characters that an eval does something with an answer in. */
const MAX_SIZE = 5_000_000;

/** They run when an object is made. */
const MAKES = ['__init__', '__new__', '__post_init__'];
/** What a `with` and a `for` ask for, and the call of an object. */
const WITH = ofAny(['__enter__', '__aenter__', '__exit__', '__aexit__']);
const FOR = ofAny(['__iter__', '__aiter__', '__next__', '__anext__']);
/** `forward` is what `torch` and `dspy` make of it. */
const CALLS = ofAny(['__call__', 'forward', 'aforward']);
/** Run before each test of a class. */
const SET_UPS = [
  'setUp',
  'setUpClass',
  'asyncSetUp',
  'setup',
  'setup_method',
  'setup_class',
];
const TEAR_DOWNS = ['tearDownClass', 'teardown_class', 'tearDown'];
const AUTO = /^\s*@[\s\S]*\bautouse\b/;
const FIXTURE = /^\s*@[^(]*\bfixture\b/;
const PROPERTY = /^\s*@[\w.]*property\b/;
const NAMES_FIXTURE = /\b(?:usefixtures|getfixturevalue)\b/;
/** `@app.post("/ask")`, `@cli.command()` */
const TIED = /^\s*@(\w+)\s*\.\s*(\w+)/;
/** `Route("/ask", ask)` */
const ROUTES =
  /(?:^|\.)(?:add_(?:api_|websocket_|api_websocket_)?route|add_url_rule|(?:WebSocket)?Route|(?:re_)?path)$/;
const VERBS = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options'];
const VERB = new RegExp(`^(?:${VERBS.join('|')})$`);
const ANY_VERB = /^(?:route|api_route|websocket|websocket_route)$/;
/** `name="ask"` of a route, and `reverse("chat:ask")`, which gives its address. */
const NAMES_IT = /\bname\s{0,9}=\s{0,9}["']$/;
const ASKS_BY_NAME = /\breverse(?:_lazy)?\s{0,9}\(\s{0,9}["']$/;
const NEEDS_LOGIN =
  /\b(?:login_required|permission_required|user_passes_test|staff_member_required|LoginRequiredMixin|PermissionRequiredMixin|IsAuthenticated|IsAdminUser)\b/;
/** `client.force_login(user)`, and the client that pytest-django signs in. */
const SIGNS_IN =
  /(?<!\bdef\s{1,9})\b\w{0,99}(?:log_?in|sign_?in|authenticate)\w{0,99}\s{0,9}\(|\.\s{0,9}credentials\s{0,9}\(|\badmin_client\b/i;
/** A longer route, or more calls around a view, no person wrote. */
const MAX_ROUTE = 2_000;
const MAX_AROUND = 3;
/** More files with addresses, or more addresses, no person wrote. */
const MAX_ROUTES = 2_000;
const PREFIX = /\b(?:url_)?prefix\s{0,9}=\s{0,9}[a-zA-Z]?(?=["'])/;

/** `self.asker = Asker(…)` */
const MADE = /^\s*(?:self\s*\.\s*)?(\w+)\s*=\s*(\w+)\s*\(/;

/** `self.client = client or OpenAI(…)`; more of them no person wrote. */
const HOLDS = /^\s*(?:self\s*\.\s*)?(\w+)\s*(?::[^=]*)?=(?!=)([\s\S]*)$/;
const MAKER = /(?:^|\bor\b|\belse\b)\s*(?:\w+\.)*(\w+)\(/g;
const MAX_MAKERS = 20;
/** The method that gives the client: `self.client()` of `self.client().create(…)` */
const GIVES_IT = /(\w+)\s{0,9}\([^()]{0,200}\)\s{0,9}$/;

const has = (part: Part, pattern: RegExp) =>
  part.lines.some((l) => pattern.test(l.text));

/** `http://test/v1/ask/?q=a` → `v1`, `ask` */
const piecesOf = (address: string) =>
  address
    .replace(/^\w{1,9}:\/\/[^/]*/, '')
    .replace(/[?#][\s\S]*$/, '')
    .split('/')
    .filter((piece) => piece !== '');
/** The route that a use is for: `path("ask/", login_required(ask))`. */
function routeAround(within: Use['within']): Use['within'] {
  let at = within;
  for (let n = 0; at && n < MAX_AROUND && !ROUTES.test(at.name); n++)
    at = at.within;
  return at && ROUTES.test(at.name) ? at : null;
}
/** `^items/(?P<id>[^/]+)/$` of `re_path` → `items/{id}/` */
const withoutPattern = (address: string) =>
  address.replace(/\(\?P<[^)]*\)/g, '{id}').replace(/^\^|\$$/g, '');
/** Whether an address such as `/v1/items/7` ends in the route `/items/{id}`. */
function endsIn(address: string, route: string): boolean {
  const [own, wanted] = [piecesOf(address), piecesOf(route)];
  const isAny = (piece: string) => /[{<%]/.test(piece);
  if (wanted.length === 0) return address.startsWith('/') && own.length === 0;
  const from = own.length - wanted.length;
  return (
    from >= 0 &&
    wanted.every((piece, i) => {
      const asked = own[from + i];
      return piece === asked || isAny(piece) || isAny(asked);
    })
  );
}

export function pythonWays({
  files,
  calls,
  leadsTo,
  leadsAny,
  loadedFor,
  isTestSide,
  urls,
  fileOf,
}: Pick<PythonGraph, 'urls' | 'fileOf'> & {
  files: ReadonlyMap<string, ReadFile>;
  calls: readonly Call[];
  /** The names that may lead to a call, and those that surely do. */
  leadsTo: (call: Call) => Record<'leads' | 'surely', ReadonlySet<string>>;
  /** The names that may lead to one of them. */
  leadsAny: ReadonlySet<string>;
  /** The files whose names a file can use without naming them in an import. */
  loadedFor: (file: string) => readonly string[];
  /** Whether a file is there for the tests: only there are conditions read. */
  isTestSide: (file: string) => boolean;
}) {
  const parts = pythonParts({ files, loadedFor });
  const { partOf, partsFor, memberOf, textsIn, topOf, wholeOf } = parts;
  const follows = pythonFollow(parts);
  const judgesAnswer = pythonAnswers({ files, parts, follows });
  const called = pythonCalled({ files: files.keys(), parts, isTestSide });
  const standIns = pythonStandIns({ parts, follows, called, isTestSide });
  const callsAt = new Set(calls.map((c) => `${c.file}:${c.line}`));
  const filled = pythonFilled(parts);
  const given = pythonGiven({ parts, filled });
  const guards = pythonGuards({
    parts,
    called,
    filled,
    given,
    requests: pythonRequests({ parts, filled }),
    leads: leadsAny,
    isCallAt: ({ file }, { at, text }) => {
      const { lexed } = files.get(file)!;
      const last = lexed.lineAt(at + text.length);
      for (let n = lexed.lineAt(at); n <= last; n++)
        if (callsAt.has(`${file}:${n}`)) return true;
      return false;
    },
  });

  const raises = pythonRaises({ parts, called, filled, given, guards });
  const claims = pythonClaims({ parts, guards });
  const mayBeOff = pythonSwitches({
    parts,
    filled,
    guards,
    claims,
    settings: productSettings({ parts, filled }),
  });

  /** `self.asker = …` anywhere: `self.asker("q")` calls what it holds, and
   * `show(self.asker)` gives on no method of that name. */
  const held = new Set<string>();
  /** The functions that wait for what a value or a function gets. */
  const waitingAt = new Map<Part, Waiting[]>();
  const tie = (part: Part, line: Line) => {
    const [, root, how] = TIED.exec(line.text) ?? [];
    if (!root) return;
    const around = part.block.parent!;
    const named = parts.resolve({ ...part, block: around }, root);
    const holders = named ? named.parts : [partOf(part.file, around)];
    const address = textsIn(part, line)[0]?.text ?? '';
    for (const holder of holders) {
      if (!holder) continue;
      let prefix = '';
      for (const l of holder.lines) {
        const at = PREFIX.exec(l.text);
        const from = l.at + (at ? at.index + at[0].length : 0);
        if (at)
          prefix = textsIn(holder, l).find((s) => s.at >= from)?.text ?? '';
      }
      const among = waitingAt.get(holder) ?? [];
      waitingAt.set(holder, among);
      among.push({ part, how, address: prefix + address, among });
    }
  };
  for (const file of files.keys())
    for (const part of parts.partsIn(file)) {
      for (const line of part.lines) {
        for (const name of setBy(line, part.block)) held.add(name);
        if (part.kind === 'def' && /^\s*@/.test(line.text)) tie(part, line);
      }
    }

  /** The names in a file that hold an object it makes itself: `a = Asker()`. */
  const makesIn = oncePer((file: string) => {
    const made = new Set<string>();
    for (const part of [...parts.partsIn(file), wholeOf(file)])
      for (const { text } of part.lines) {
        const [, name, root] = MADE.exec(text) ?? [];
        const found = name ? parts.resolve(part, root)?.parts : [];
        if (found?.some((p) => p.kind === 'class')) made.add(name);
      }
    return made;
  });
  /** The code of a line up to a place in the file. */
  const before = ({ at, text }: Line, to: number) =>
    text.slice(Math.max(0, to - at - 40), to - at);
  /** The texts that a call gets. */
  const textsAt = (part: Part, line: Line, { at }: { at: number }) => {
    const text = line.text.slice(at, at + MAX_ROUTE);
    const end = nextSign(text, 1, ')');
    return textsIn(part, { at: line.at + at, text: text.slice(0, end) });
  };
  /** The list of addresses in a file of Django, by the name of its module. */
  const addressesIn = (module: string): Part[] =>
    parts.lookUp(fileOf(module) ?? '', 'urlpatterns').parts;
  /** What surely does not come to a call in a line of a test: the product leaves
   * before it, or an error ends the line, also in `ask(Question(""))`. */
  const lostIn = ({
    part,
    line,
    text,
    uses,
  }: {
    part: Part;
    line: Line;
    text: string;
    uses: readonly Use[];
  }) => {
    /** Where the brackets of the calls around some uses open. */
    const around = (inside: Iterable<Use>) => {
      const all = new Set<number>();
      for (const use of inside)
        for (let w = use.within; w && !all.has(w.at); w = w.within)
          all.add(w.at);
      return ({ isCalled, at }: Use) =>
        isCalled && all.has(text.indexOf('(', at));
    };
    const unmade = new Set(uses.filter((u) => guards.isUnmade(part, line, u)));
    const isUnmade = around(unmade);
    const raised = new Set(uses.filter((u) => raises.isRaised(part, line, u)));
    const isRaised = around(raised);
    return (use: Use) =>
      unmade.has(use) ||
      raised.has(use) ||
      isUnmade(use) ||
      (isRaised(use) && raises.isRaised(part, line, use, true)) ||
      guards.isStopped(part, line, use);
  };
  /** What each use in some lines adds. With `isSure`, what a condition in a line
   * may leave out does not count. */
  const readLines = (part: Part, lines: readonly Line[], isSure: boolean) => {
    const out: { key: string; use: Partial<Used> }[] = [];
    const isOwn = (name: string) =>
      !!parts.resolve(part, name.split('.')[0])?.parts.length;
    for (const line of lines) {
      if (IMPORT.test(line.text) || /^\s*class\b/.test(line.text)) continue;
      const { text } = withoutTypes(parts.codeOf(part, line));
      const texts = textsIn(part, line);
      const always: Partial<Used> = {
        asked: [
          ...(/^\s*(?:async\s+)?with\b/.test(text) ? WITH : []),
          ...(/\bfor\b/.test(text) ? FOR : []),
        ],
        fixtures: NAMES_FIXTURE.test(text) ? texts.map((s) => s.text) : [],
      };
      out.push({ key: '', use: always });
      const uses = usesIn({ text, isSure, isOwn });
      const isLost = isSure ? lostIn({ part, line, text, uses }) : () => false;
      for (const use of uses) {
        if (isLost(use)) continue;
        const { parts: found, chain, isLocal } = partsFor(part, use);
        const { root, owner, within, isCalled, isUsed } = use;
        const named = owner ? parts.resolve(part, owner)?.parts : found;
        const own = /^(?:self|cls|super)$/.test(root || (owner ?? ''))
          ? parts.classAround(part)
          : named?.length === 1 && named[0].kind === 'class'
            ? named[0]
            : null;
        const read = chain.map((name, i): Ask => {
          const holder = chain[i - 1] ?? (root || owner);
          const isMade = !holder || makesIn(part.file).has(holder);
          return {
            name,
            of: i === 0 ? own : null,
            isOpen: !isTestSide(part.file) && !isMade,
          };
        });
        if (!isUsed) {
          out.push({ key: '', use: { read } });
          continue;
        }
        const last = read.at(-1);
        const isHeld = last ? held.has(last.name) : isLocal;
        const asked = last && (isCalled || !isHeld) ? [last] : [];
        if (isCalled && isHeld) asked.push(...CALLS);
        // `path("chat/", include("chat.urls"))`, `path("ask/", Ask.as_view())`
        const isInclude = root === 'include' && found.length === 0;
        const isGiven = !isCalled || isInclude || chain.at(-1) === 'as_view';
        const around = isGiven ? routeAround(within) : null;
        const said = around ? textsAt(part, { at: line.at, text }, around) : [];
        const [route] = said;
        const module = isInclude && said.find((s) => s.at > line.at + use.at);
        const behind = module ? addressesIn(module.text) : found;
        const waiting = behind.map((p) => ({
          part: p,
          how: 'route',
          address: withoutPattern(route?.text ?? ''),
          name: said.find((s) => NAMES_IT.test(before(line, s.at)))?.text,
          at: route?.at,
          among: [],
          isClosed: NEEDS_LOGIN.test(within?.name ?? ''),
        }));
        out.push({
          key: [root, ...use.chain].join('.'),
          use: { read, asked, ...(route ? { waiting } : { parts: found }) },
        });
      }
    }
    return out;
  };
  /** The same for what surely runs: also what is used on each of the ways. */
  const readFlow = (part: Part, flow: Flow): ReturnType<typeof readLines> => {
    const idle = given.idleIn(part);
    const lines = flow.lines.filter((l) => !idle.has(l.at));
    const out = readLines(part, lines, true);
    for (const ways of flow.ways) {
      const [first = [], ...others] = ways.map((way) => readFlow(part, way));
      const keys = others.map((way) => new Set(way.map((u) => u.key)));
      for (const u of first)
        if (keys.length === 0 || (u.key && keys.every((k) => k.has(u.key))))
          out.push(u);
    }
    return out;
  };
  const linesIn = (flow: Flow): Line[] =>
    flow.lines.concat(
      ...flow.ways.map((ways) => (ways.length === 1 ? linesIn(ways[0]) : []))
    );
  /** What the statements at the top of a file surely run. */
  const flows = oncePer((mode: Mode) => {
    const topFlow = oncePer((file: string) =>
      flowOf(files.get(file)!.blocks[0].lines, mode)
    );
    const isSureAt = oncePer(
      (file: string) => new Set(linesIn(topFlow(file)).map((l) => l.at))
    );
    return { topFlow, isSureAt };
  });
  const usesOf = oncePer((mode: Mode) => {
    const { topFlow, isSureAt } = flows(mode);
    return oncePer((part: Part): Used => {
      const { file, kind, name, lines } = part;
      const all = noUse();
      const take = (use: Partial<Used>) => {
        for (const part of use.parts ?? []) all.parts.push(part);
        for (const ask of use.asked ?? []) all.asked.push(ask);
        for (const ask of use.read ?? []) all.read.push(ask);
        for (const name of use.fixtures ?? []) all.fixtures.push(name);
        for (const one of use.waiting ?? []) all.waiting.push(one);
      };
      take({ waiting: waitingAt.get(part) });
      if (!isTestSide(file)) {
        for (const { use } of readLines(part, lines, false)) take(use);
        return all;
      }
      const isTop = kind === 'value' || kind === 'file';
      const flow =
        part === wholeOf(file)
          ? topFlow(file)
          : isTop
            ? { lines: lines.filter((l) => isSureAt(file).has(l.at)), ways: [] }
            : flowOf(lines, mode);
      for (const { use } of readFlow(part, flow)) take(use);
      // `path("/ask", ask)` does not ask for that address.
      const routes = new Set(all.waiting.map((w) => w.at));
      for (const line of given.isTurnedDown(part) ? [] : linesIn(flow)) {
        const sent = given.requestIn(part, line);
        for (const { text: own, at } of textsIn(part, line)) {
          const isName = ASKS_BY_NAME.test(before(line, at));
          const text = isName ? `name:${own.split(':').at(-1)}` : own;
          if (sent) all.requests.push({ text, sent });
          else if (!routes.has(at)) all.said.push(text);
        }
      }
      if (
        kind === 'def' &&
        (/^(?:test|pytest_)/.test(name) || has(part, FIXTURE))
      )
        for (const { text } of lines)
          for (const name of withoutTypes(text).parameters)
            all.fixtures.push(name);
      return all;
    });
  });

  /** The fixtures that the tests of a file can take, the nearest first. */
  const fixturesFor = oncePer((file: string) => {
    const found = new Map<string, Part[]>();
    for (const from of [file, ...loadedFor(file)]) {
      const given = (files.get(from)?.bound ?? []).flatMap(
        (b) => parts.lookUp(from, b.local).parts
      );
      for (const part of [
        ...(files.has(from) ? parts.partsIn(from) : []),
        ...given,
      ]) {
        const mark = part.lines.find((l) => FIXTURE.test(l.text));
        if (part.kind !== 'def' || !mark) continue;
        const name = /\bname\s{0,9}=/.test(mark.text)
          ? textsIn(part, mark)[0]?.text
          : part.name;
        addTo(found, name ?? part.name, part);
      }
    }
    return found;
  });

  /** The files that a file surely loads. */
  const loads = oncePer((file: string): string[] =>
    linesIn(flows('eval').topFlow(file))
      .filter((l) => IMPORT.test(l.text))
      .flatMap((l) => pythonImports({ code: l.text }))
      .flatMap((i) => i.locals)
      .flatMap((name) => parts.boundIn(file).get(name)?.to ?? [])
      .flatMap(({ file: to }) => {
        const folders = path.posix.dirname(to).split('/');
        const packages = folders.map((_, i) =>
          path.posix.join(...folders.slice(0, i + 1), '__init__.py')
        );
        return [to, ...packages].filter((f) => files.has(f));
      })
  );
  const loadedFrom = oncePer((file: string) => {
    const seen = new Set(
      [file, ...loadedFor(file)].filter((f) => files.has(f))
    );
    for (const f of seen) for (const next of loads(f)) seen.add(next);
    return seen;
  });
  /** The statement on each line, with the block that it is in. */
  const statementsIn = oncePer((file: string) => {
    const { lexed, blocks } = files.get(file)!;
    const byLine = new Map<number, { block: Block; line: Line }>();
    for (const block of blocks)
      for (const line of block.lines) {
        const last = lexed.lineAt(line.at + line.text.length);
        for (let n = lexed.lineAt(line.at); n <= last; n++)
          byLine.set(n, { block, line });
      }
    return byLine;
  });

  /** What makes the things in a file: `OpenAI` for `client = OpenAI()`. */
  const makersIn = oncePer((file: string) => {
    const by = new Map<string, string[]>();
    for (const block of files.get(file)!.blocks)
      for (const { text } of block.lines) {
        const [, name, value] = HOLDS.exec(text) ?? [];
        for (const [, maker] of name ? value.matchAll(MAKER) : [])
          addTo(by, name, maker);
      }
    return by;
  });
  /** How the product asks the model: `OpenAI`, `client`, `responses`, `create`. */
  const chainOf = oncePer(({ file, line, callee = '' }: Call): string[] => {
    const last = callee.split('.').at(-1)!;
    const text = statementsIn(file).get(line)?.line.text ?? '';
    const own = usesIn({ text, isSure: false, isOwn: () => true }).find(
      ({ root, chain }) => (chain.at(-1) ?? root) === last
    );
    const [, from] = GIVES_IT.exec(text.slice(0, own?.at).slice(-300)) ?? [];
    const chain = own
      ? [own.root || (own.owner ?? from ?? ''), ...own.chain].filter(Boolean)
      : callee.split('.');
    const holder = chain.find((name) => !SELF.test(name)) ?? '';
    const makers = makersIn(file).get(holder) ?? [];
    return [...makers.slice(0, MAX_MAKERS), ...chain];
  });

  /** What waits for the addresses that start in a file of Django, and may lead
   * to a call. */
  const routesFrom = oncePer((file: string): Waiting[] => {
    const lists = parts.lookUp(file, 'urlpatterns').parts;
    const queue = lists.map((part) => ({ part, prefix: '' }));
    const all: Waiting[] = [];
    for (const { part, prefix } of queue)
      for (const w of usesOf('test')(part).waiting) {
        // Files that name each other come back here.
        if (all.length + queue.length >= MAX_ROUTES) return all;
        const address = `${prefix}/${w.address}`;
        const isClosed = w.isClosed || has(w.part, NEEDS_LOGIN);
        if (w.part.name === 'urlpatterns')
          queue.push({ part: w.part, prefix: address });
        else if (leadsAny.has(nameIn(w.part.file, w.part.name)))
          all.push({ ...w, address, isClosed });
      }
    return all;
  });

  /** What runs before each test of a class. */
  const setUpsOf = oncePer((part: Part) => [
    ...SET_UPS.flatMap((name) => memberOf(part, name)),
    ...[...parts.familyOf(part)]
      .flatMap(parts.allInside)
      .filter((p) => p.kind === 'def' && has(p, AUTO)),
  ]);
  const readIn = (part: Part, name: string) =>
    memberOf(part, name).filter((p) => has(p, PROPERTY));

  const signsIn = oncePer(
    (part: Part) => isTestSide(part.file) && has(part, SIGNS_IN)
  );

  /** All that surely runs from some parts on. What ran before them made the
   * objects that they ask, but asks nothing of theirs. */
  const run = ({
    start,
    before,
    given,
    useOf,
    fixtures,
    effort,
  }: {
    start: readonly Part[];
    before?: Run;
    /** The classes that a test uses, when it gives objects of its own to the
     * product: what this asks of such an object it asks only of these. */
    given?: ReadonlySet<Part>;
    useOf: (part: Part) => Used;
    fixtures: ReadonlyMap<string, readonly Part[]>;
    effort: { left: number };
  }): Run => {
    const seen = new Set(before?.seen);
    const classes = [...(before?.classes ?? [])];
    const waiting = new Set(before?.waiting);
    const said = new Set<string>();
    const requests: Used['requests'] = [];
    const [asked, read] = [0, 1].map(() => new Map<string, Set<Part | null>>());
    const queue: Part[] = [];
    const add = (more: readonly Part[]) => {
      effort.left -= more.length;
      for (const part of more)
        if (!seen.has(part)) {
          seen.add(part);
          queue.push(part);
        }
    };
    const isFor = (of: Part | null, c: Part) =>
      of === null || parts.familyOf(c).has(of);
    const isGiven = oncePer((name: string) =>
      [...(given ?? [])].some(
        (c) => isTestSide(c.file) && memberOf(c, name).length > 0
      )
    );
    const askFor = (
      { name, of, isOpen }: Ask,
      [before, membersOf]: [typeof asked, typeof memberOf]
    ) => {
      if (isOpen && !of && isGiven(name)) {
        for (const c of given!) add(membersOf(c, name));
        return;
      }
      const all = before.get(name) ?? new Set();
      if (all.has(null) || all.has(of)) return;
      before.set(name, all.add(of));
      for (const c of classes) if (isFor(of, c)) add(membersOf(c, name));
    };
    const follow = (part: Part) => {
      const use = useOf(part);
      add(use.parts);
      if (part.kind === 'class') {
        classes.push(part);
        for (const name of MAKES) add(memberOf(part, name));
        for (const [names, membersOf] of [
          [asked, memberOf],
          [read, readIn],
        ] as const)
          for (const [name, all] of names)
            if ([...all].some((of) => isFor(of, part)))
              add(membersOf(part, name));
      }
      for (const ask of use.asked) askFor(ask, [asked, memberOf]);
      for (const ask of use.read) askFor(ask, [read, readIn]);
      for (const name of use.fixtures) {
        const own = fixtures.get(name) ?? [];
        // One with the same name may take the one that it replaces.
        add(part.name === name ? own : own.slice(0, 1));
      }
      for (const text of use.said) said.add(text);
      requests.push(...use.requests);
      for (const w of use.waiting) waiting.add(w);
      effort.left -= use.asked.length + use.read.length + classes.length + 1;
    };
    const isAskedFor = (waiting: Waiting) => {
      const { part, how, address, name, among, isClosed } = waiting;
      effort.left -= said.size + requests.length;
      if (how === 'command') {
        const name = address || part.name.replaceAll('_', '-');
        const isOnly = among.filter((w) => w.how === how).length === 1;
        return isOnly || said.has(name) || said.has(part.name);
      }
      const isVerb =
        VERB.test(how) && [how, 'request', 'stream'].some((v) => asked.has(v));
      if (!isVerb && !ANY_VERB.test(how)) return false;
      if (isClosed && ![...seen].some(signsIn)) return false;
      const isIt = (text: string) =>
        endsIn(text, address) || (!!name && text === `name:${name}`);
      const run = () =>
        part.kind === 'class' ? VERBS.flatMap((v) => memberOf(part, v)) : [];
      return (
        [...said].some(isIt) ||
        requests.some(
          ({ text, sent }) =>
            isIt(text) &&
            ![part, ...run()].some((p) => guards.isRefused(p, sent))
        )
      );
    };
    effort.left -= seen.size;
    add(start);
    for (let i = 0; effort.left > 0; i++) {
      if (i === queue.length)
        add([...waiting].filter(isAskedFor).map((w) => w.part));
      if (i === queue.length) break;
      follow(queue[i]);
    }
    return { seen, classes, waiting, read };
  };

  /** How an eval judges what the parts on the way to a call give. */
  const judgesIn = (
    leading: readonly Part[],
    asked: Pick<Followed, 'own' | 'fixtures' | 'effort'>,
    together: readonly Part[]
  ) => {
    const answers = new Set(
      leading.filter(
        (p) =>
          p.kind !== 'class' ||
          CALLS.some(({ name }) => memberOf(p, name).length > 0)
      )
    );
    return judgesAnswer(
      {
        ...asked,
        isSource: (part) => answers.has(part),
        members: leading.flatMap((p): [string, Kind][] =>
          p.kind === 'def' && p.block.parent?.kind === 'class'
            ? [[p.name, givesYesNo(p.name, p.lines) ? 'part' : 'whole']]
            : []
        ),
      },
      together
    );
  };

  /** Follows the tests of a file, or an eval. */
  return ({
    file,
    before,
    mode,
    tests,
  }: {
    file: string;
    /** All that run. */
    tests: () => readonly Block[];
    /** What runs before each of them. */
    before: readonly { file: string; block: Block }[];
    /** An eval or a live test has to ask the model itself, and to judge the
     * answer. */
    mode: Mode;
  }) => {
    const at = {
      useOf: usesOf(mode),
      fixtures: fixturesFor(file),
      effort: { left: MAX_STEPS },
    };
    const lines = { left: MAX_SIZE };
    /** What sees the same as a test that stands in a class or in the file. */
    const togetherIn = oncePer((around: Block): Part[] => {
      const own = tests().filter((b) => b.parent === around);
      const holder = partOf(file, around);
      const ends = holder?.kind === 'class' ? TEAR_DOWNS : [];
      return [
        ...own.flatMap((b) => partOf(file, b) ?? []),
        ...ends.flatMap((name) => memberOf(holder!, name)),
      ];
    });
    const asksIn = [file, ...loadedFor(file)].flatMap((f) => urls.get(f) ?? []);
    const waiting = new Set([...new Set(asksIn)].flatMap(routesFrom));
    /** With the classes that a test uses (`given`), what these change. */
    const runBefore = (given?: ReadonlySet<Part>) =>
      run({
        ...at,
        start: before.map((b) => partOf(b.file, b.block) ?? topOf(b.file)),
        given,
        before: { seen: new Set(), classes: [], waiting, read: new Map() },
      });
    const first = runBefore();
    /** Which calls surely run with a test and the classes around it, or with
     * the whole file. */
    return (test: readonly Block[]): ((call: Call) => Judged) => {
      if (at.effort.left <= 0) return () => null;
      const start = test.flatMap((block) => {
        const part = partOf(file, block) ?? wholeOf(file);
        return part.kind === 'class' ? [part, ...setUpsOf(part)] : [part];
      });
      let ran = run({ ...at, start, before: first });
      const asked = {
        own: [...ran.seen].filter((p) => isTestSide(p.file)),
        fixtures: at.fixtures,
        effort: lines,
      };
      if (standIns.givesObjects(asked)) {
        const used = asked.own.flatMap((p) => at.useOf(p).parts);
        const given = new Set(used.filter((p) => p.kind === 'class'));
        ran = run({ ...at, start, before: runBefore(given), given });
      }
      const { seen, read } = ran;
      if (at.effort.left <= 0) return () => null;
      const ofProduct = new Map<string, Part[]>();
      for (const p of seen)
        if (!isTestSide(p.file)) addTo(ofProduct, nameIn(p.file, p.name), p);
      /** What runs of the product on the way to a call. */
      const onTheWay = oncePer((leads: ReadonlySet<string>) =>
        [...leads].flatMap((node) => ofProduct.get(node) ?? [])
      );
      const judges = oncePer((leads: ReadonlySet<string>): Judged => {
        if (mode === 'test') return 'sure';
        const together = test[0]?.parent ? togetherIn(test[0].parent) : [];
        const judged = judgesIn(onTheWay(leads), asked, together);
        // A live test is only a hint that there may be an eval.
        return mode === 'live' && judged ? 'sure' : judged;
      });
      const comesTo = (call: Call): boolean => {
        const found = statementsIn(call.file).get(call.line);
        if (!found) return false;
        const { block, line } = found;
        const part = partOf(call.file, block);
        // An address does nothing before something reads it.
        const names = call.callee === 'endpoint' ? setBy(line, block) : [];
        if (part)
          return (
            seen.has(part) &&
            (part.kind === 'def' ||
              names.length === 0 ||
              names.some((name) => read.has(name)))
          );
        return names.length > 0
          ? names.some((name) =>
              parts.lookUp(call.file, name).parts.some((p) => seen.has(p))
            )
          : loadedFrom(file).has(call.file) &&
              flows('eval').isSureAt(call.file).has(line.at);
      };
      return (call) => {
        if (!comesTo(call)) return null;
        const { leads, surely } = leadsTo(call);
        const judged = judges(leads);
        const isProof =
          judged &&
          (mode !== 'test' ||
            (claims.sawAsked(asked.own, chainOf(call)) !== false &&
              !mayBeOff({
                own: asked.own,
                onTheWay: onTheWay(leads),
                chain: chainOf(call),
              }))) &&
          !standIns.handsOver({
            ...asked,
            leads,
            surely,
            callee: call.callee ?? '',
            isEval: mode !== 'test',
          });
        return isProof ? judged : null;
      };
    };
  };
}
