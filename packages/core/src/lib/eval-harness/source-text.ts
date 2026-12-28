/** Text of the user's code for graph.json, which an agent reads too. Pure. */
import { blankSecrets } from '../secret-lines';

/** At most `max` characters of `text`, with `…` for what may be a secret. Asked
 * before the cut: the first half of a key looks like nothing. */
export const sourceText = (text: string, max: number) =>
  blankSecrets(text).slice(0, max);

/** A model id written in the code; none when it looks like a secret. */
export const modelIdText = (id: string | null) =>
  id === null || blankSecrets(id) !== id ? null : id;
