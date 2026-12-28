import { isUnwritten } from '../not-written';

const lines = (...all: string[]) => all.join('\n');

describe('a line that a person still has to write', () => {
  it.each([
    [
      'Python',
      'def test_ask():',
      '    raise NotImplementedError("Not written yet")',
    ],
    [
      'Python in a loop',
      'for i in (1, 2):',
      '    try:',
      '        raise NotImplementedError("Not written yet")',
    ],
    ['Go', 'func answer() {', '\tpanic("Not written yet")', '}'],
    [
      'a Go test',
      'func TestAsk(t *testing.T) {',
      '\tt.Fatal("Not written yet")',
      '}',
    ],
    [
      'a Go test in one line',
      'func TestAsk(t *testing.T) { t.Fatal("Not written yet") }',
    ],
    [
      'a Go test with a condition in its title',
      '\tt.Run("if empty", func(t *testing.T) { t.Fatal("Not written yet") })',
    ],
    [
      'C#',
      '    {',
      '        throw new NotImplementedException("Not written yet");',
      '    }',
    ],
    ['Java', '    void asks() {', '        fail("Not written yet");', '    }'],
    [
      'Java in two lines',
      '        throw new UnsupportedOperationException(',
      '            "Not written yet: ask");',
    ],
    ['Kotlin', '    try {', '        TODO("Not written yet")'],
    ['PHP', '    {', "        self::fail('Not written yet');", '    }'],
    [
      'PHP with a name from the root',
      "throw new \\LogicException('Not written yet');",
    ],
    ['Rust', 'fn answer() {', '    panic!("Not written yet");', '}'],
    [
      'Ruby',
      '  it "asks" do',
      '    raise NotImplementedError, "Not written yet"',
      '  end',
    ],
    [
      'a line after a condition',
      'def test_ask():',
      '    if not KEY:',
      '        return',
      '    raise NotImplementedError("Not written yet")',
    ],
  ])('stops in %s', (_label, ...text) => {
    expect(isUnwritten(lines(...text))).toBe(true);
  });

  it.each([
    [
      'a condition in Python',
      'def test_ask():',
      '    if not text:',
      '        raise ValueError("Not written yet")',
    ],
    [
      'a condition in one line',
      '    if not text: raise ValueError("Not written yet")',
    ],
    [
      'the other branch',
      '    if text:',
      '        check(text)',
      '    else:',
      '        raise ValueError("Not written yet")',
    ],
    [
      'a condition in Go',
      '\tif err != nil {',
      '\t\tt.Fatal("Not written yet")',
      '\t}',
    ],
    [
      'a condition over two lines',
      'if (',
      '    text == null',
      ') {',
      '    fail("Not written yet");',
      '}',
    ],
    [
      'the other branch after a bracket',
      '    } else {',
      '        fail("Not written yet");',
      '    }',
    ],
    [
      'a loop in a condition',
      '    if (text.isEmpty()) {',
      '        for (var c : all) {',
      '            fail("Not written yet");',
    ],
    [
      'a condition after it in Ruby',
      '    raise ArgumentError, "Not written yet" if text.empty?',
    ],
    ['the word or', '    text or raise(ArgumentError, "Not written yet")'],
    [
      'a sign for or',
      "    $text ?? throw new LogicException('Not written yet');",
    ],
    [
      'one of the forms of a value',
      '    match answer {',
      '        None => panic!("Not written yet"),',
    ],
    [
      'a caught error',
      '    } catch (IOException e) {',
      '        fail("Not written yet");',
    ],
    [
      'a text for the call',
      '    it "does not fail on a draft" do',
      '      ask("Not written yet")',
    ],
    ['an expected text', '    assert_equal "Not written yet", title("")'],
    ['a comment', '    // fail("Not written yet");'],
  ])('is not there with %s', (_label, ...text) => {
    expect(isUnwritten(lines(...text))).toBe(false);
  });
});
