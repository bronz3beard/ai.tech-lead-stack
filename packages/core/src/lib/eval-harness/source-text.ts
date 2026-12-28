/** Text of the user's code for graph.json, which an agent reads too. Pure. */
import { findSecrets } from '../secret-lines';

const LEFT_OUT = '(left out: it looks like a secret)';

/** At most `max` characters of `text`, or a note when it holds what looks like a
 * secret. Asked before the cut: the first half of a key looks like nothing. */
export const sourceText = (text: string, max: number) =>
  findSecrets(text).length > 0 ? LEFT_OUT : text.slice(0, max);

/** A model id written in the code; none when it looks like a secret. */
export const modelIdText = (id: string | null) =>
  id === null || findSecrets(id).length > 0 ? null : id;
