/**
 * The `add_pack` tool: turns on an optional pack because the user asked for it.
 * The save function is passed in: it lives with the install code, which is
 * `.mjs` that Jest cannot load.
 */
import { z } from 'zod';

const PACK_LABELS = {
  design: 'Design and UI',
  pm: 'Product managers',
  hr: 'Recruiting',
} as const;

/** The packs a user can turn on; developer is always on. */
export const OPTIONAL_PACKS = ['design', 'pm', 'hr'] as const;

const argsSchema = z.object({ pack: z.enum(OPTIONAL_PACKS) });

/** What the app is told the toolbox is for, so a plain request finds a skill. */
export const SERVER_INSTRUCTIONS =
  'Tech-Lead Stack holds step-by-step skills for engineering, product management, design and recruiting work. When the user asks for help with such work and has not picked a command, call list_skills and load the skill that fits with get_skills; they do not need to know skill names. When the user asks to add recruiting, product manager or design skills, call add_pack.';

export async function handleAddPack(
  args: unknown,
  {
    addPack,
    onChanged,
  }: {
    /** Saves the pack; false when it was saved before. */
    addPack: (pack: string) => Promise<boolean>;
    /** Tells the app that its command list changed. */
    onChanged: () => Promise<void>;
  }
) {
  const reply = (text: string, isError = false) => ({
    content: [{ type: 'text' as const, text }],
    isError,
  });
  const parsed = argsSchema.safeParse(args);
  if (!parsed.success) {
    return reply(
      `add_pack takes one pack: ${OPTIONAL_PACKS.join(', ')}.`,
      true
    );
  }
  const { pack } = parsed.data;
  const label = PACK_LABELS[pack];
  let added: boolean;
  try {
    added = await addPack(pack);
  } catch (error) {
    return reply(
      `The ${label} pack was not added: ${(error as Error).message}`,
      true
    );
  }
  if (!added) return reply(`The ${label} pack is already on.`);
  await onChanged();
  return reply(
    `The ${label} pack is on. Its skills work now; if they are not in the command menu yet, restart the app.`
  );
}
