import { countQuestions, splitCodeBlocks } from '../turn-analysis';
import corpus from './fixtures/real-replies.json';

/**
 * The question counter, held to replies that real models wrote. Each fixture entry is a reply copied verbatim from an eval run, with
 * `questions` counted by reading it (never by running the counter) under the
 * documented rule: a numbered or bulleted item is one question, a question
 * mark in code or in a reference is none.
 *
 * To add entries: run `pnpm run aristotle:eval -- --json`, copy a reply, count
 * its questions by reading it, and add it here. When the counter disagrees
 * with the count, decide which is wrong before changing either.
 */
const count = (reply: string) => countQuestions(splitCodeBlocks(reply).prose);

describe('question counting on real replies', () => {
  it('covers more than one model', () => {
    expect(new Set(corpus.map((entry) => entry.model)).size).toBeGreaterThan(1);
  });

  it.each(corpus.map((entry) => [entry.id, entry] as const))(
    'counts %s as it was counted by hand',
    (_id, entry) => {
      expect(count(entry.reply)).toBe(entry.questions);
    }
  );
});
