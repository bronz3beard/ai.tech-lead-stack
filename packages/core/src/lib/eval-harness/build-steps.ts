/**
 * "How to build each one" in `report.md`: each recipe of `solutions.ts` once,
 * with every place it applies to, and the links to it. Pure.
 */
import path from 'node:path';

import { needOf, rankedEntries, unseenChecks } from './gap-groups';
import { gapText, NO_RECIPE } from './gap-text';
import type { GraphFile } from './graph-schema';
import { nameSpan, printable } from './printable';
import { isParsed } from './required-controls';
import { solutionFor } from './solutions';

type Place = GraphFile['touchpoints'][number];
interface Need {
  place: Place;
  requirement: string;
}
interface Step {
  heading: string;
  requirement: string;
  missing: Place[];
  /** The places where the check may be there. */
  unproven: Place[];
  /** What a detector looked at and found without the check. */
  found: string[];
}

const placesOf = (step: Omit<Step, 'heading'>) => [
  ...step.missing,
  ...step.unproven,
];
const languageOf = ({ class: cls, file }: Place) => {
  if (cls === 'prompt') return '.md';
  return isParsed(file) ? 'TypeScript/JavaScript' : path.posix.extname(file);
};

/** Equal for two needs whose code differs in the name of the place's file only:
 * they share a recipe. */
function recipeKey({ place, requirement }: Need): string {
  const language = languageOf(place);
  const file = `place${language.startsWith('.') ? language : '.ts'}`;
  const { title, files } = solutionFor({
    place: { ...place, file, line: 1 },
    requirement,
  });
  return [title, ...files.map((f) => f.code.replaceAll(file, ''))].join('\n');
}

/** Every gap, the ranked ones first, then every check that could not be told. */
function needsOf(
  graph: GraphFile
): (Need & { list: 'missing' | 'unproven'; found: string[] })[] {
  const places = new Map(graph.touchpoints.map((t) => [t.id, t]));
  const ranked = rankedEntries(graph).flatMap((e) => e.gaps);
  return [
    ...[...new Set([...ranked, ...graph.gaps])].map((g) => ({
      place: places.get(g.touchpointId)!,
      requirement: g.requirement,
      list: 'missing' as const,
      // The first item is the place itself.
      found: g.evidence.slice(1),
    })),
    ...graph.touchpoints.flatMap((place) =>
      unseenChecks(place).map((requirement) => ({
        place,
        requirement,
        list: 'unproven' as const,
        found: [],
      }))
    ),
  ].filter((n) => n.requirement !== NO_RECIPE);
}

/** The title of a step. Where another step has the same title, also what sets
 * them apart: the kind of place, the language, or both. */
function headingOf(
  step: Omit<Step, 'heading'>,
  all: readonly Omit<Step, 'heading'>[]
): string {
  const titleOf = (s: typeof step) =>
    gapText({ cls: placesOf(s)[0].class, requirement: s.requirement })
      .cheapestControl;
  const title = titleOf(step);
  const same = all.filter((s) => titleOf(s) === title);
  if (same.length === 1) return title;
  const names = (of: typeof all, name: (p: Place) => string) => [
    ...new Set(of.flatMap(placesOf).map(name)),
  ];
  const label = [(p: Place) => p.class, languageOf].flatMap((name) =>
    names(same, name).length > 1 ? names([step], name) : []
  );
  return `${title} (${label.join(', ')})`;
}

/** The anchor GitHub and editors give a heading. */
const anchorOf = (heading: string) =>
  heading
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/ /g, '-');

export function buildSteps(graph: GraphFile): {
  steps: Step[];
  /** The titles of the recipes for `places`, each a link to its step. */
  link: (places: readonly Place[], requirement: string) => string;
} {
  const groups = new Map<string, Omit<Step, 'heading'>>();
  for (const { list, found, ...need } of needsOf(graph)) {
    const key = recipeKey(need);
    const { requirement } = need;
    const group = groups.get(key) ?? {
      requirement,
      missing: [],
      unproven: [],
      found: [],
    };
    group[list].push(need.place);
    group.found.push(...found);
    groups.set(key, group);
  }
  const all = [...groups.values()];
  const steps = all.map((s) => ({ heading: headingOf(s, all), ...s }));
  const headings = new Map(
    [...groups.keys()].map((key, i) => [key, steps[i].heading])
  );
  const link = (places: readonly Place[], requirement: string) => {
    if (requirement === NO_RECIPE)
      return gapText({ cls: places[0].class, requirement }).cheapestControl;
    const own = places.map((place) => recipeKey({ place, requirement }));
    return [...new Set(own)]
      .map((key) => headings.get(key)!)
      .map((heading) => `[${heading}](#${anchorOf(heading)})`)
      .join(' or ');
  };
  return { steps, link };
}

/** `folder`: `file:line`, `file:line`; the next folder. */
function byFolder(places: readonly Place[]): string {
  const folders = new Map<string, string[]>();
  for (const { file, line } of places) {
    const { dir, base } = path.posix.parse(file);
    folders.set(dir, [
      ...(folders.get(dir) ?? []),
      nameSpan(`${base}:${line}`),
    ]);
  }
  return [...folders]
    .map(([dir, names]) => `${nameSpan(dir || '.')}: ${names.join(', ')}`)
    .join('; ');
}

/** A code block whose fence is longer than any run of backticks in the code. */
function codeBlock(file: string, code: string): string[] {
  const runs = (code.match(/`+/g) ?? []).map((run) => run.length);
  const fence = '`'.repeat(Math.max(3, ...runs.map((n) => n + 1)));
  const language = path.posix.extname(file.replace(/:\d+$/, '')).slice(1);
  return [`\`${file}\`:`, '', `${fence}${language}`, code.trimEnd(), fence, ''];
}

export function buildLines(steps: readonly Step[]): string[] {
  if (!steps.length) return [];
  return [
    '## How to build each one',
    '',
    'Each recipe is here once, with every place it is for; its code is written for the first one. `./.ai/rtk-run run eval-harness show <touchpointId>` prints it for another place; the ids are in the [coverage matrix](#coverage-matrix). A path with a line number is code you have. Any other path is a new file, or one to add to when you have it.',
    '',
    ...steps.flatMap((step) => {
      const [place] = placesOf(step);
      const { requirement, missing, unproven, found } = step;
      const { files, doneWhen } = solutionFor({
        place: printable(place),
        requirement,
      });
      const where = [
        ...(missing.length ? [`Missing at ${byFolder(missing)}.`] : []),
        ...(found.length
          ? [`Found without it: ${found.map(nameSpan).join(', ')}.`]
          : []),
        ...(unproven.length ? [`Not proven at ${byFolder(unproven)}.`] : []),
      ];
      return [
        `### ${step.heading}`,
        '',
        `**${needOf(requirement) === 'eval' ? 'Eval' : 'Harness check'}** (\`${requirement}\`). ${where.join(' ')}`,
        '',
        ...files.flatMap((f) => codeBlock(f.path, f.code)),
        `Done when: ${doneWhen}`,
        '',
      ];
    }),
  ];
}
