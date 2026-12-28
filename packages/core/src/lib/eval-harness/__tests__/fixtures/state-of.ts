import { type Files, graphOf } from './graph-of';

/** What the report says about one check of the call in `file`, and the files
 * it names when it cannot tell. */
export async function stateOf(
  files: Files,
  file: string,
  requirement: string,
  shown = (item: string) => item
) {
  const g = await graphOf(files);
  const t = g.touchpoints.find((x) => x.file === file);
  if (!t) throw new Error(`no touchpoint in ${file}`);
  if (
    g.gaps.some((x) => x.touchpointId === t.id && x.requirement === requirement)
  )
    return 'gap';
  if (t.present.includes(requirement)) return 'present';
  if (!t.unknown.includes(`control:${requirement}`)) return 'not listed';
  const notes = g.notes.filter(
    (n) => n.touchpointId === t.id && n.rung === requirement
  );
  return ['unknown', ...notes.flatMap((n) => n.evidence).map(shown)].join(' ');
}

/** The same, with only the files: without the reason behind each. */
export const plainStateOf = (files: Files, file: string, requirement: string) =>
  stateOf(files, file, requirement, (item) => item.split(': ')[0]);
