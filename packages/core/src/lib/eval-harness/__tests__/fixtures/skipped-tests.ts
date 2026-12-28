/** Example code that is judged, not run: ways in which each language marks a
 * test that may not run. The language, the mark, and how it is put into the
 * test of `language-cases.ts`. */
export const MAY_NOT_RUN: [string, string, (test: string) => string][] = [
  ['Go', 'a build line', (t) => `//go:build integration\n\n${t}`],
  ['Go', 't.Skip', (t) => t.replace('{ Ask', '{ t.Skip("later"); Ask')],
  ['Java', '@Disabled', (t) => t.replace('@Test', '@Disabled @Test')],
  ['Kotlin', '@Ignore', (t) => t.replace('@Test', '@Ignore @Test')],
  ['C#', 'Skip =', (t) => t.replace('[Fact]', '[Fact(Skip = "later")]')],
  [
    'C#',
    'an eval left out',
    (t) => t.replace('[Fact]', '[Fact, Trait("kind", "eval")]'),
  ],
  [
    'Ruby',
    'xit',
    (t) => t.replace('it(', 'xit(').replace(/end\n$/, '  it("b") { 1 }\nend\n'),
  ],
  [
    'PHP',
    'markTestSkipped',
    (t) => t.replace('{ (new', '{ $this->markTestSkipped(); (new'),
  ],
  ['Rust', '#[ignore]', (t) => t.replace('async fn', '#[ignore]\nasync fn')],
  ['Rust', 'a feature', (t) => `#![cfg(feature = "e2e")]\n${t}`],
  [
    'Swift',
    'XCTSkip',
    (t) => t.replace('{ Asker', '{ throw XCTSkip("later"); Asker'),
  ],
  ['Dart', 'skip:', (t) => t.replace("ask('q')", "ask('q'), skip: true")],
  ['Elixir', '@tag :skip', (t) => t.replace('  test', '  @tag :skip\n  test')],
  [
    'Go',
    'a missing key',
    (t) => t.replace('{ Ask', '{ if os.Getenv("KEY") == "" { return }; Ask'),
  ],
];
