/** Text of the user's code for graph.json, which an agent reads too. Pure. */
import { blankSecrets, mayHoldSecret } from '../secret-lines';

const LEFT_OUT = '(left out: it looks like a secret)';
const hasSecret = (text: string) => text.split('\n').some(mayHoldSecret);

/** At most `max` characters of `text`, or a note when it holds what looks like a
 * secret. Asked before the cut: the first half of a key looks like nothing. */
export function sourceText(text: string, max: number): string {
  const blank = blankSecrets(text);
  return hasSecret(blank) ? LEFT_OUT : blank.slice(0, max);
}

/** A model id written in the code; none when it looks like a secret. */
export const modelIdText = (id: string | null) =>
  id === null || hasSecret(id) || blankSecrets(id) !== id ? null : id;
