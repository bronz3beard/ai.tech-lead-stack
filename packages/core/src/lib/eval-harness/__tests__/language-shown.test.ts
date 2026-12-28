import { CASES } from './fixtures/language-cases';
import { verdictsOf } from './fixtures/verdicts-of';

/** Per language: an eval that drops the answer. */
const EVALS: Record<string, [string, string]> = {
  Go: [
    'package main\nimport "example.com/x/ask"\nfunc main() { … }\n',
    'ask.Ask(c, "q")',
  ],
  Java: [
    'package evals;\nimport shop.Ask;\nclass AnswersEval { @Test void a() { …; } }\n',
    'Ask.ask(real, "q")',
  ],
  Kotlin: [
    'package evals\nimport shop.ask\nclass AnswersEval { @Test fun a() { …; println("done") } }\n',
    'ask(real, "q")',
  ],
  'C#': [
    'using Shop;\npublic class AnswersEval { [Fact] public void A() { …; } }\n',
    'Ask.Go(real, "q")',
  ],
  Ruby: ['require_relative "../lib/ask"\n…\n', 'Asker.new.ask(real, "q")'],
  PHP: ['<?php\nuse Shop\\Ask;\n…;\n', '(new Ask())->ask($real, "q")'],
  Rust: [
    'use my_crate::ask;\n\nfn main() { …; println!("done"); }\n',
    'ask::ask(&real, "q")',
  ],
  Swift: ['import App\n…\n', '_ = try await Asker().ask("q")'],
  Dart: ["import '../lib/ask.dart';\nvoid main() { …; }\n", "ask('q')"],
  Elixir: ['…\n', 'Shop.Ask.ask("q")'],
};

/** What is followed further is told by the projects in `whole-projects`. */
describe.each(Object.entries(EVALS))(
  'an eval that judges nothing: %s',
  (name, [eval_, asks]) => {
    const c = CASES[name];
    const judge = (does: string) => {
      const files = {
        ...c.project,
        [c.file]: c.code,
        [c.eval[0]]: eval_.replace('…', () => does),
      };
      return verdictsOf({ files, file: c.file })['CL-EVAL'];
    };
    it('is not confirmed when it drops the answer', () => {
      expect(judge(asks)).toBe(`unknown ${c.eval[0]}`);
    });
  }
);
