/**
 * What a user told `init` once and should not have to repeat: that the toolbox
 * is behind a gateway, that RTK is left alone, and which editors to set up.
 * For each, a flag of this run comes first, then what the install record
 * (`choices` in ~/.tech-lead-stack/installed.json) says. The gateway choice of
 * an install from before that field existed is read from the editors. Pure, so
 * init and doctor always agree.
 */
import { z } from 'zod';

import { findToolboxEntries } from './doctor-checks.js';
import type { EditorState, PlanOptions } from './init-plan.js';

const choicesSchema = z.object({
  /** false: chosen with --no-behind-gateway, so no longer read from entries. */
  behindGateway: z
    .union([z.literal(false), z.object({ passesPrompts: z.boolean() })])
    .optional()
    .catch(undefined),
  rtk: z.literal(false).optional().catch(undefined),
  editors: z.array(z.string()).optional().catch(undefined),
});

export type Choices = z.infer<typeof choicesSchema>;

/** The record's choices; null when no init that keeps them has run. */
export const recordedChoices = (record: { choices?: unknown }) =>
  choicesSchema
    .nullable()
    .catch(null)
    .parse(record.choices ?? null);

/** The flags of this run; undefined where none was given. */
export interface AskedChoices {
  /** false: --no-behind-gateway. */
  behindGateway?: { passesPrompts: boolean } | false;
  rtk?: boolean;
  editors?: PlanOptions['editors'];
}

const entriesOf = (state: EditorState) =>
  state.config.state === 'read' ? findToolboxEntries(state.config.config) : [];

/**
 * The editor that shows an earlier --behind-gateway: its only toolbox entry
 * serves the slash commands. Beside a gateway that shows the toolbox, plain
 * init writes that entry too, so there it proves nothing.
 */
const editorShowingGateway = (states: EditorState[]) =>
  states.find((s) => {
    const entries = entriesOf(s);
    return entries.length > 0 && entries.every((e) => e.serves === 'prompts');
  });

/** What this run does, and a line for each choice kept from an earlier one. */
export function decideChoices({
  asked,
  recorded,
  states,
  guarded,
}: {
  asked: AskedChoices;
  recorded: Choices | null;
  states: EditorState[];
  /** Editors whose read guard is in place: always kept up to date. */
  guarded: string[];
}): Pick<PlanOptions, 'behindGateway' | 'editors'> & {
  rtk: boolean;
  kept: string[];
} {
  const kept: string[] = [];

  let behindGateway = asked.behindGateway || null;
  if (asked.behindGateway === undefined) {
    const shown = editorShowingGateway(states);
    if (recorded?.behindGateway) {
      behindGateway = recorded.behindGateway;
      kept.push(
        'The toolbox stays behind your gateway, as you chose in an earlier run. To connect your editors directly, add --no-behind-gateway.'
      );
    } else if (recorded?.behindGateway === undefined && shown) {
      behindGateway = { passesPrompts: false };
      kept.push(
        `The toolbox stays behind your gateway: its entry in ${shown.label} serves only the slash commands. To connect your editors directly, add --no-behind-gateway.`
      );
    }
  }

  const rtk = asked.rtk ?? recorded?.rtk ?? true;
  if (!rtk && asked.rtk === undefined)
    kept.push(
      'RTK is left alone, as you chose in an earlier run. To set it up, add --rtk.'
    );

  let editors = asked.editors ?? 'auto';
  if (!asked.editors && recorded?.editors) {
    const connected = states
      .filter((s) => entriesOf(s).length > 0)
      .map((s) => s.editor);
    editors = [...new Set([...recorded.editors, ...connected, ...guarded])];
    kept.push(
      `Only ${editors.join(', ')}, as you chose in an earlier run. To set up every editor, add --ide auto.`
    );
  }
  return { behindGateway, rtk, editors, kept };
}

/**
 * The choices to record after this run. From a clone, --ide and --no-rtk count
 * for that run only: install.sh passes both to every init it starts.
 */
export function choicesToSave({
  asked,
  recorded,
  fromClone,
}: {
  asked: AskedChoices;
  recorded: Choices | null;
  fromClone: boolean;
}): Choices | null {
  const next: Choices = { ...recorded };
  if (asked.behindGateway !== undefined)
    next.behindGateway = asked.behindGateway;
  if (asked.rtk) delete next.rtk;
  if (asked.rtk === false && !fromClone) next.rtk = false;
  if (asked.editors === 'auto') delete next.editors;
  // An earlier init that set up every editor is not narrowed by a later --ide.
  else if (asked.editors && !fromClone && (!recorded || recorded.editors))
    next.editors = [
      ...new Set([...(recorded?.editors ?? []), ...asked.editors]),
    ];
  return fromClone && !recorded && Object.keys(next).length === 0 ? null : next;
}
