import { capQuestions } from '../question-cap';
import { countQuestions, splitCodeBlocks } from '../turn-analysis';
import corpus from './fixtures/real-replies.json';

/**
 * The question counter and the question cap, held to replies that real models
 * wrote. Each fixture entry is a reply copied verbatim from an eval run, with
 * `questions` counted by reading it (never by running the counter) under the
 * documented rule: a numbered or bulleted item is one question, a question
 * mark in code or in a reference is none.
 *
 * To add entries: run `pnpm run aristotle:eval -- --json`, copy a reply, count
 * its questions by reading it, and add it here. When the counter disagrees
 * with the count, decide which is wrong before changing either.
 */
const count = (reply: string) => countQuestions(splitCodeBlocks(reply).prose);
const words = (text: string) => text.split(/\s+/).filter(Boolean);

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

describe('the question cap on real replies', () => {
  it.each(corpus.map((entry) => [entry.id, entry] as const))(
    'leaves %s unchanged at the limit of three',
    (_id, entry) => {
      // Every reply in the corpus is inside the limit when counted by hand.
      expect(capQuestions(entry.reply)).toEqual({ text: entry.reply, cut: 0 });
    }
  );

  it.each(corpus.map((entry) => [entry.id, entry] as const))(
    'holds %s to one question by removing text only',
    (_id, entry) => {
      const { text, cut } = capQuestions(entry.reply, 1);

      expect(count(text)).toBeLessThanOrEqual(1);
      expect(cut).toBe(Math.max(entry.questions - 1, 0));

      // Nothing is added or reworded: every word left was in the reply.
      const original = new Set(words(entry.reply));
      expect(words(text).filter((word) => !original.has(word))).toEqual([]);

      // Code blocks and references survive the cut.
      expect(splitCodeBlocks(text).codeBlocks).toEqual(
        splitCodeBlocks(entry.reply).codeBlocks
      );
    }
  );
});
