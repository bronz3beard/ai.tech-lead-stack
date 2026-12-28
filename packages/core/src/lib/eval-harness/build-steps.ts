/**
 * "How to build each one" in `report.md`: each recipe of `solutions.ts` once,
 * with every place it applies to, and the links to it. Pure.
 */
import path from 'node:path';

import { needOf, rankedEntries, unseenChecks } from './gap-groups';
import { gapText, NO_RECIPE } from './gap-text';
import type { GraphFile } from './graph-schema';
import { CLASSES, checkName } from './plain-names';
import { nameSpan, printable } from './printable';
import type { ProjectFiles } from './project-files';
import { isParsed } from './required-controls';
import { isForAll } from './language-solutions';
import { isSameCode, type OwnCode, ownCode, wordsIn } from './same-code';
import { type Solution, solutionFor } from './solutions';

type Place = GraphFile['touchpoints'][number];
interface Need {
  place: Place;
  requirement: string;
}
interface Step {
  heading: string;
  /** For the first place. */
  recipe: Solution;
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

/** The title of each step. Where others have the same title, also what sets them
 * apart: the kind of place, the language, or both, and else a number. */
function headingsOf(steps: readonly Omit<Step, 'heading'>[]): string[] {
  const parts = steps.map((step) => {
    const { title } = step.recipe;
    const same = steps.filter((s) => s.recipe.title === title);
    const names = (of: typeof same, name: (p: Place) => string) => [
      ...new Set(of.flatMap(placesOf).map(name)),
    ];
    const label = [(p: Place) => CLASSES[p.class], languageOf].flatMap(
      (name) => (names(same, name).length > 1 ? names([step], name) : [])
    );
    return { title, label };
  });
  const seen = new Map<string, number>();
  const textOf = ({ title, label }: (typeof parts)[number]) =>
    label.length ? `${title} (${label.join(', ')})` : title;
  const texts = parts.map(textOf);
  return parts.map(({ title, label }, i) => {
    if (texts.filter((t) => t === texts[i]).length === 1) return texts[i];
    const version = (seen.get(texts[i]) ?? 0) + 1;
    seen.set(texts[i], version);
    return textOf({ title, label: [...label, `version ${version}`] });
  });
}

/** The anchor GitHub and editors give a heading. */
const anchorOf = (heading: string) =>
  heading
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/ /g, '-');

export function buildSteps(
  graph: GraphFile,
  project?: ProjectFiles
): {
  steps: Step[];
  /** The titles of the recipes for `places`, each a link to its step. */
  link: (places: readonly Place[], requirement: string) => string;
} {
  const sources = project?.sources ?? [];
  const forAll = sources.filter((s) => isForAll(s.file));
  const texts = new Map(
    sources.filter((s) => !isForAll(s.file)).map((s) => [s.file, s])
  );
  const words = new Map(sources.map((s) => [s.file, wordsIn(s.text)]));
  const groups: (Omit<Step, 'heading'> & { code: OwnCode })[] = [];
  /** By place and check: its group. */
  const groupOf = new Map<string, number>();
  const keyOf = (place: Place, requirement: string) =>
    `${requirement} ${place.id}`;
  for (const { list, found, place, requirement } of needsOf(graph)) {
    const own = texts.get(place.file);
    const recipe = solutionFor({
      place: printable(place),
      requirement,
      manifests: project?.manifests,
      // Without the code of the other places: with many it takes long to go through.
      sources: own ? [own, ...forAll] : forAll,
    });
    const code = ownCode({ place, recipe, words: words.get(place.file) });
    const known = groups.findIndex(
      (g) => g.requirement === requirement && isSameCode(g.code, code)
    );
    const at = known < 0 ? groups.length : known;
    groups[at] ??= {
      requirement,
      recipe,
      code,
      missing: [],
      unproven: [],
      found: [],
    };
    groups[at][list].push(place);
    groups[at].found.push(...found);
    groupOf.set(keyOf(place, requirement), at);
  }
  const headings = headingsOf(groups);
  const steps = groups.map((group, i) => ({ heading: headings[i], ...group }));
  const link = (places: readonly Place[], requirement: string) => {
    if (requirement === NO_RECIPE)
      return gapText({ cls: places[0].class, requirement }).cheapestControl;
    const own = places.map((p) => groupOf.get(keyOf(p, requirement))!);
    return [...new Set(own)]
      .map((at) => `[${headings[at]}](#${anchorOf(headings[at])})`)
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
    'Each recipe is here once, with every place it is for; its code is written for the first one. Places that need other code, for example because their project has other tools, have a version of their own. `./.ai/rtk-run run eval-harness show <place> --max-bytes 20000` prints it for another place; [Every place, check by check](#every-place-check-by-check) has the names to use. A path with a line number is code you have. Any other path is a new file, or one to add to when you have it.',
    '',
    ...steps.flatMap((step) => {
      const { requirement, missing, unproven, found } = step;
      const { files, doneWhen } = step.recipe;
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
        `**${needOf(requirement) === 'eval' ? 'Eval' : 'Harness check'}**: ${checkName(requirement)}. ${where.join(' ')}`,
        '',
        ...files.flatMap((f) => codeBlock(f.path, f.code)),
        `Done when: ${doneWhen}`,
        '',
      ];
    }),
  ];
}
