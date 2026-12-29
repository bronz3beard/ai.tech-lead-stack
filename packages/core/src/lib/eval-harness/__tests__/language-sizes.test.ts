import { getsNothing, stopsOf } from '../language-empty';
import { unitsOf } from '../language-links';
import { codeOf } from '../language-statements';
import { ABOVE } from './fixtures/functions-above';
import { CASES } from './fixtures/language-cases';
import { timeOf } from './fixtures/time-of';
import { verdictsOf } from './fixtures/verdicts-of';

const SHORT = 'Hello';
const LONG = 'one two three four five six seven';

/** Per language: the line behind which a check stands, those that end the
 * function for the short text, those that end it for the long one, and those
 * that go on with both. */
const CHECKS: Record<
  string,
  { after: string; short: string[]; long: string[]; never: string[] }
> = {
  Go: {
    after: 'var answer Answer\n',
    short: [
      'if len(q) < 10 {\n return answer, nil\n}',
      'if 10 > len(q) {\n return answer, nil\n}',
      'if utf8.RuneCountInString(strings.TrimSpace(q)) <= 9 {\n return answer, ErrShort\n}',
      'if len([]rune(q)) < 10 {\n return answer, ErrShort\n}',
      'if n := len(q); n < 10 {\n return answer, ErrShort\n}',
      'const least = 10\nif len(q) < least {\n return answer, ErrShort\n}',
      'if len(strings.Fields(q)) < 5 {\n return answer, nil\n}',
      'if len(strings.Split(q, " ")) < 5 {\n return answer, nil\n}',
      'if q == "" || len(q) < 10 {\n return answer, nil\n}',
      'if q != "ping" && len(q) < 10 {\n return answer, nil\n}',
      'if !(len(q) >= 10) {\n return answer, nil\n}',
      'switch {\ncase len(q) < 10:\n return answer, nil\n}',
      'q = strings.TrimSpace(q)\nshort := len(q) < 10\nif short {\n log.Println("short")\n return answer, nil\n}',
      'if len(q) >= 10 {\n log.Println("long")\n} else {\n return answer, nil\n}',
      'if len(q) < 10 {\n panic("short")\n}',
    ],
    long: [
      'if len(q) > 20 {\n return answer, ErrLong\n}',
      'if 20 < len(q) {\n return answer, ErrLong\n}',
      'if len(q) < 3 || len(q) > 20 {\n return answer, ErrLong\n}',
      'if size := len(q); size > 4*5 {\n return answer, ErrLong\n}',
      'if c == nil || len(q) > 20 {\n return answer, ErrLong\n}',
    ],
    never: [
      'if len(q) < 10 {\n log.Println("short")\n}',
      'if len(q) > 20 {\n q = q[:20]\n}',
      'if len(q) > 20 {\n q = q[:20]\n}\nif len(q) > 25 {\n return answer, ErrLong\n}',
      'if len(q) < 10 {\n q = q + " and more words"\n}\nif len(q) < 10 {\n return answer, ErrShort\n}',
      'q += strings.Repeat(" more", 10)\nif len(q) < 10 {\n return answer, ErrShort\n}',
      'if len(q) < limits.Least {\n return answer, ErrShort\n}',
      'if len(q) > 0 && len(q) < 3 {\n return answer, ErrShort\n}',
      'if len(strings.Split(q, ",")) < 5 {\n return answer, nil\n}',
      'if strings.HasPrefix(q, "/") && len(q) < 10 {\n return answer, nil\n}',
      'if len(q) % 2 == 1 {\n return answer, nil\n}',
      'if len(q) < 10 {\n q = strings.Map(func(r rune) rune {\n  return r\n }, q)\n}',
      'for _, line := range strings.Split(q, "\\n") {\n if len(line) < 10 {\n  continue\n }\n}',
    ],
  },
  Java: {
    after: 'throws Exception {\n',
    short: [
      'if (q.length() < 10) return "";',
      'if (q == null || q.length() < 10) {\n  throw new IllegalArgumentException("q");\n}',
      'if (10 > q.trim().length()) return "";',
      'if (q.strip().split("\\\\s+").length < 5) return "";',
      'if (q.split(" ").length < 5) return "";',
      'if (StringUtils.length(q) <= 9) { return ""; }',
      'int size = q.length();\nif (size < 10) return "";',
      'final int LEAST = 10;\nif (q.length() < LEAST) return "";',
      'String clean = q == null ? "" : q.strip();\nif (clean.length() < 10) return "";',
      'if (q.isBlank()) {\n  return "";\n} else if (q.length() < 10) {\n  return q;\n}',
      'Preconditions.checkArgument(q.length() >= 10, "too short");',
      'if (q.codePointCount(0, q.length()) < 10) return "";',
      'boolean isShort = q.length() < 10;\nif (isShort) return "";',
      // It belongs to the statement that asks.
      'if (q.length() >= 10)',
      'if (!(q.length() < 10))',
    ],
    long: [
      'if (q.length() > 20) throw new TooLong();',
      'if (q.length() > 20) {\n  log.error("too long");\n  throw new TooLong();\n}',
      'try {\n  if (q.length() > 20) throw new TooLong();\n} catch (TooLong e) {\n  return "";\n}',
      'if (q.length() <= 20)',
    ],
    never: [
      'if (q.length() < 10) log.warn("short");',
      'if (q.length() < 10) log.error("short");',
      'if (q.length() < 10) this.count++;',
      'if (q.length() > 20) q = q.substring(0, 20);',
      'if (q.length() < MIN) return "";',
      'if (q.lines().count() < 5) return "";',
      'if (tokens(q) < 10) return "";',
      'if (q.length() - 5 < 10) return "";',
      'if (q.startsWith("/") && q.length() < 40) return help();',
      'if (q.split(",").length < 5) return "";',
      'q = pad(q);\nif (q.length() < 10) return "";',
      'if (other.length() < 10) return "";',
      'if (c == null) return "";',
      'if (q.length() == 0) return "";',
    ],
  },
  Kotlin: {
    after: 'q: String): String {\n',
    short: [
      'if (q.length < 10) return ""',
      'require(q.length >= 10) { "too short" }',
      'require(q.length >= 10)',
      'if (q.isBlank() || q.trim().length < 10) {\n  return ""\n}',
      'if (q.split(" ").size < 5) return ""',
      'if (q.split("\\\\s+".toRegex()).size < 5) return ""',
      'if (q.length in 1..9) return ""',
      'if (q.length !in 10..100) return ""',
      'val own = q.takeIf { it.length >= 10 } ?: return ""',
      'when {\n  q.length < 10 -> return ""\n}',
      'if (q.count() < 10) error("too short")',
    ],
    long: [
      'require(q.length <= 20) { "too long" }',
      'if (q.length > 20) return ""',
      'if (q.length !in 1..20) return ""',
    ],
    never: [
      'if (q.length < 10) println("short")',
      'require(q.isNotBlank())',
      'if (q.count { it == \' \' } < 5) return ""',
      'if (q.lines().size < 5) return ""',
      'require(q.length >= limits.least)',
      'val own = q.takeIf { it.length >= 10 } ?: "Hello"',
    ],
  },
  'C#': {
    after: 'string q)\n    {\n',
    short: [
      'if (q.Length < 10) return "";',
      'if (string.IsNullOrEmpty(q) || q.Length < 10)\n {\n  throw new ArgumentException(nameof(q));\n}',
      'if (q.Length is < 10) return "";',
      'if (q.Trim().Length <= 9) return "";',
      'if (q.Split(\' \').Length < 5) return "";',
      'if (q.Split(\' \', StringSplitOptions.RemoveEmptyEntries).Length < 5) return "";',
      'const int Least = 10;\nif (q.Length < Least) return "";',
      'ArgumentOutOfRangeException.ThrowIfLessThan(q.Length, 10);',
      'if (q?.Length < 10) return "";',
    ],
    long: [
      'if (q.Length > 20) throw new TooLong();',
      'ArgumentOutOfRangeException.ThrowIfGreaterThan(q.Length, 20);',
    ],
    never: [
      'if (q.Length < 10) logger.LogWarning("short");',
      'if (q.Length > 20) q = q[..20];',
      'if (q.Length < options.Least) return "";',
      'if (q.Split(\',\').Length < 5) return "";',
    ],
  },
  Ruby: {
    after: 'def ask(client, q)\n',
    short: [
      'return "" if q.length < 10',
      'return "" if q.to_s.strip.size < 10',
      'raise ArgumentError, "q" unless q.size >= 10',
      'return "" if q.split.size < 5',
      'return "" if q.split(" ").length < 5',
      'return "" if q.split(/\\s+/).count < 5',
      'return "" if q.nil? || q.length < 10',
      'return "" if q.nil? or q.length < 10',
      'if q.length < 10\n  return ""\nend',
      'unless q.length >= 10\n  return ""\nend',
      'q.length >= 10 or return ""',
      'words = q.split\nreturn "" if words.size < 5',
      'q = q.strip\nreturn "" if q.size < 10',
    ],
    long: [
      'raise TooLong if q.size > 20',
      'raise TooLong if q.bytesize > 20',
      'return "" unless q.length <= 20',
    ],
    never: [
      'logger.warn("short") if q.size < 10',
      'q = q[0, 20] if q.size > 20',
      'q << " and some more"\nreturn "" if q.size < 10',
      'return "" if q.count("a") < 10',
      'return "" if q.lines.size < 5',
      'return "" if q.size < limits.least',
      'return "" if q.split(",").size < 5',
    ],
  },
  PHP: {
    after: 'string $q): string\n    {\n',
    short: [
      "if (strlen($q) < 10) { return ''; }",
      "if (mb_strlen(trim($q), 'UTF-8') < 10) return '';",
      "if ($q === '' || strlen($q) < 10) return '';",
      "if (str_word_count($q) < 5) return '';",
      "if (count(explode(' ', $q)) < 5) return '';",
      "if (count(preg_split('/\\s+/', $q)) < 5) return '';",
      "$size = strlen($q);\nif ($size < 10) return '';",
      "if (Str::length($q) < 10) return '';",
      "if (10 > \\strlen($q)) return '';",
      'abort_if(strlen($q) < 10, 422);',
    ],
    long: [
      'if (mb_strlen($q) > 20) throw new TooLong();',
      'throw_if(strlen($q) > 20, TooLong::class);',
    ],
    never: [
      "if (strlen($q) < 10) { Log::error('short'); }",
      'if (strlen($q) > 20) { $q = substr($q, 0, 20); }',
      "$q .= ' and some more words';\nif (strlen($q) < 10) return '';",
      "if (strlen($q) < $this->least) return '';",
      "if (count(explode(',', $q)) < 5) return '';",
    ],
  },
  Rust: {
    after: 'Result<String, Error> {\n',
    short: [
      'if q.len() < 10 { return Ok(q.to_string()); }',
      'if q.chars().count() < 10 {\n  return Err(Error::Short);\n}',
      'if q.trim().is_empty() || q.trim().len() < 10 { bail!("too short"); }',
      'ensure!(q.len() >= 10, "too short");',
      'if q.split_whitespace().count() < 5 { return Ok(q.to_string()); }',
      'let words: Vec<&str> = q.split_whitespace().collect();\nif words.len() < 5 { return Ok(q.to_string()); }',
      "if q.split(' ').count() < 5 { return Ok(q.to_string()); }",
      'let n = q.len();\nif n < 10 { return Err(Error::Short); }',
      'if q.len() < 10usize { return Err(Error::Short); }',
    ],
    long: [
      'if q.len() > 20 { return Err(Error::TooLong); }',
      'ensure!(q.len() <= 20);',
      'if q.len() as u32 > 20 { return Err(Error::TooLong); }',
    ],
    never: [
      'if q.len() < 10 { warn!("short"); }',
      'let q = &format!("{q} and some more words");\nif q.len() < 10 { return Err(Error::Short); }',
      'if q.lines().count() < 5 { return Err(Error::Short); }',
      'if q.len() < limits.least { return Err(Error::Short); }',
    ],
  },
  Swift: {
    after: 'async throws -> String {\n',
    short: [
      'guard q.count >= 10 else { return "" }',
      'guard !q.isEmpty, q.count >= 10 else { return "" }',
      'if q.count < 10 { return q }',
      'if q.trimmingCharacters(in: .whitespacesAndNewlines).count < 10 { throw AskError.short }',
      'if q.split(separator: " ").count < 5 { return "" }',
      'if q.components(separatedBy: " ").count < 5 { return "" }',
      'if q.components(separatedBy: .whitespaces).count < 5 { return "" }',
      'let words = q.split(separator: " ")\nguard words.count > 4 else { return "" }',
      'precondition(q.count >= 10)',
    ],
    long: [
      'guard q.count <= 20 else { throw AskError.long }',
      'if q.utf8.count > 20 { throw AskError.long }',
    ],
    never: [
      'if q.count < 10 { print("short") }',
      'guard q.count >= least else { return "" }',
      'if q.split(separator: ",").count < 5 { return "" }',
      'guard c.count >= 10 else { return "" }',
    ],
  },
  Dart: {
    after: 'ask(String q) async {\n',
    short: [
      "if (q.length < 10) return '';",
      "if (q.trim().length < 10) {\n  throw ArgumentError('q');\n}",
      "if (q.split(' ').length < 5) return '';",
      "if (q.split(RegExp(r'\\s+')).length < 5) return '';",
      "final size = q.runes.length;\nif (size < 10) return '';",
      "if (q.isEmpty || q.length < 10) { return ''; }",
    ],
    long: ['if (q.length > 20) throw TooLong();'],
    never: [
      "if (q.length < 10) print('short');",
      'if (q.length > 20) q = q.substring(0, 20);',
      "if (q.split(',').length < 5) return '';",
      "if (q.length < least) return '';",
    ],
  },
  Elixir: {
    after: 'def ask(q) do\n',
    short: [
      'if String.length(q) < 10, do: raise(ArgumentError)',
      'if String.length(String.trim(q)) < 10 do\n  raise ArgumentError, "q"\nend',
      'unless byte_size(q) >= 10, do: raise(ArgumentError)',
      'if length(String.split(q)) < 5, do: throw(:short)',
      'if q |> String.trim() |> String.length() < 10, do: throw(:short)',
      'size = q |> String.trim() |> String.length()\nif size < 10, do: throw(:short)',
      'if is_nil(q) or String.length(q) < 10, do: throw(:short)',
      'if String.length(q) in 1..9, do: throw(:short)',
    ],
    long: [
      'if String.length(q) > 20, do: raise(ArgumentError)',
      'if byte_size(q) > 20 do\n  raise ArgumentError\nend',
    ],
    never: [
      'if String.length(q) < 10, do: IO.puts("short")',
      'if String.length(q) < least(), do: raise(ArgumentError)',
      'if length(String.split(q, ",")) < 5, do: throw(:short)',
      'q = q <> " and some more words"\nif String.length(q) < 10, do: throw(:short)',
    ],
  },
};

describe.each(Object.entries(CHECKS))(
  'the length of a text that a test gives: %s',
  (name, { after, short, long, never }) => {
    const c = CASES[name];
    const [file, test] = c.test;
    const isProof = (check: string, q: string) => {
      const files = {
        ...c.project,
        [c.file]: c.code.replace(
          after,
          () => `${after}${check.replace(/^/gm, '    ')}\n`
        ),
        [file]: test.replace(/(["'])q\1/, `$1${q}$1`),
      };
      expect(files[c.file]).not.toBe(c.code);
      const said = verdictsOf({ files, file: c.file })['CL-TEST'];
      return said === `present ${file}`;
    };
    it.each(short)('ends the function when it is too short: %s', (check) => {
      expect([SHORT, LONG].map((q) => isProof(check, q))).toEqual([
        false,
        true,
      ]);
    });
    it.each(long)('ends the function when it is too long: %s', (check) => {
      expect([SHORT, LONG].map((q) => isProof(check, q))).toEqual([
        true,
        false,
      ]);
    });
    it.each(never)('ends nothing: %s', (check) => {
      expect([SHORT, LONG].map((q) => isProof(check, q))).toEqual([true, true]);
    });
  }
);

/** Per language: a function above the one that calls. It ends with the short
 * text, or it goes on with both. */
const FUNCTIONS: Record<string, { short: string[]; never: string[] }> = {
  Go: {
    short: [
      `func Reply(c openai.Client, text string) string {
	answer := text
	if len(text) >= 10 {
		answer, _ = Ask(c, text)
	}
	return answer
}`,
      `func Reply(c openai.Client, text string) string {
	if tooShort(text) {
		return text
	}
	answer, _ := Ask(c, strings.TrimSpace(text))
	return answer
}

func tooShort(text string) bool { return len(text) < 10 }`,
      `func Reply(c openai.Client, text string) string {
	if err := validate(text); err != nil {
		return ""
	}
	answer, _ := Ask(c, text)
	return answer
}

func validate(text string) error {
	if text == "" {
		return errors.New("empty")
	}
	return checkLength(len(text))
}

func checkLength(n int) error {
	if n < 10 {
		return &LengthError{n}
	}
	return nil
}`,
      `func Reply(c openai.Client, text string) string {
	if len(text) < 10 {
		return text
	} else if c == nil {
		return ""
	}
	answer, _ := Ask(c, text)
	return answer
}`,
      `func Reply(c openai.Client, text string) string {
	isLong, err := check(text)
	if err != nil || !isLong {
		return ""
	}
	answer, _ := Ask(c, text)
	return answer
}

func check(text string) (bool, error) {
	if len(text) >= 10 {
		return true, nil
	}
	return false, nil
}`,
      `func Reply(c openai.Client, text string) string {
	if err := check(text); err != nil {
		return ""
	}
	answer, _ := Ask(c, text)
	return answer
}

func check(text string) error {
	if len(text) >= 10 {
		return nil
	}
	return errors.New("short")
}`,
      `func Reply(c openai.Client, text string) string {
	if c == nil || len(text) < 10 {
		return ""
	}
	answer, _ := Ask(c, text)
	return answer
}`,
      `func Reply(c openai.Client, text string) string {
	if text != "ping" && len(text) < 10 {
		return ""
	}
	answer, _ := Ask(c, text)
	return answer
}`,
      `func Reply(c openai.Client, text string) string {
	switch len(text) {
	case 0, 1, 2, 3:
		return ""
	case 4, 5, 6:
		return text
	}
	answer, _ := Ask(c, text)
	return answer
}`,
      `func Reply(c openai.Client, text string) string {
	switch n := len(text); {
	case n > 100:
		text = text[:100]
	case n < 10:
		return ""
	}
	answer, _ := Ask(c, text)
	return answer
}`,
      `func Reply(c openai.Client, text string) string {
	if shorterThan(text, 10) {
		return ""
	}
	answer, _ := Ask(c, text)
	return answer
}

func shorterThan(text string, least int) bool { return len(text) < least }`,
      `func Reply(c openai.Client, text string) string {
	switch n := len(text); {
	case n == 0:
		return ""
	case n < 10:
		return text
	default:
		answer, _ := Ask(c, text)
		return answer
	}
}`,
      `func Reply(c openai.Client, text string) string {
	switch len(text) {
	case 0, 1, 2, 3, 4, 5:
		return ""
	}
	answer, _ := Ask(c, text)
	return answer
}`,
      `func Reply(c openai.Client, text string) string {
	switch {
	case user == nil:
		return "nobody"
	case len(text) < 10:
		return "short"
	}
	answer, _ := Ask(c, text)
	return answer
}`,
    ],
    never: [
      `func Reply(c openai.Client, text string) string {
	if len(text) < 10 {
		text = "Reply to this: " + text
	}
	answer, _ := Ask(c, text)
	return answer
}`,
      `func Reply(c openai.Client, text string) string {
	if tooShort(text) {
		log.Println("short")
	}
	answer, _ := Ask(c, text)
	return answer
}

func tooShort(text string) bool { return len(text) < 10 }`,
      `func Reply(c openai.Client, text string) string {
	if isLong(text) {
		answer, _ := Ask(c, text)
		return answer
	}
	return ""
}

func isLong(text string) bool {
	if len(text) < 3 {
		return false
	}
	return count(text) > 1
}`,
      `func Reply(c openai.Client, text string) string {
	validate(text)
	answer, _ := Ask(c, text)
	return answer
}

func validate(text string) error {
	if len(text) < 10 {
		return errors.New("short")
	}
	return nil
}`,
      `func Reply(c openai.Client, text string, least int) string {
	if len(text) < least {
		return ""
	}
	answer, _ := Ask(c, text)
	return answer
}`,
      `func Reply(c openai.Client, text string) string {
	if err := check(text); err != nil {
		return ""
	}
	answer, _ := Ask(c, text)
	return answer
}

func check(text string) error {
	if words[text] {
		return nil
	}
	return errors.New("unknown")
}`,
      `func Reply(c openai.Client, text string) string {
	if !force && len(text) < 10 {
		return ""
	}
	answer, _ := Ask(c, text)
	return answer
}`,
      `func Reply(c openai.Client, text string) string {
	if !strings.HasSuffix(text, "?") && len(text) < 10 {
		return ""
	}
	answer, _ := Ask(c, text)
	return answer
}`,
      `func Reply(c openai.Client, text string) string {
	if force || len(text) >= 10 {
		answer, _ := Ask(c, text)
		return answer
	}
	return ""
}`,
      `func Reply(c openai.Client, text string) string {
	if !valid(text) {
		return ""
	}
	answer, _ := Ask(c, text)
	return answer
}

func valid(text string) bool {
	if force {
		return true
	}
	return len(text) >= 10
}`,
      `func Reply(c openai.Client, text string) string {
	switch {
	case len(text) < 7:
		log.Println("short")
	case len(text) < 10:
		return ""
	}
	answer, _ := Ask(c, text)
	return answer
}`,
      `func Reply(c openai.Client, text string) string {
	switch len(text) {
	case 0, 1, 2:
		return ""
	}
	answer, _ := Ask(c, text)
	return answer
}`,
      `func Reply(c openai.Client, text string) string {
	switch len(text) {
	case 0, 1, 2, 3, 4, 5:
		log.Println("short")
	}
	answer, _ := Ask(c, text)
	return answer
}`,
      `func Reply(c openai.Client, text string) string {
	kind := "long"
	switch {
	case len(text) < 10:
		kind = "short"
	}
	answer, _ := Ask(c, text+kind)
	return answer
}`,
      `func Reply(c openai.Client, text string) string {
	for _, part := range parts {
		if len(text) < 10 {
			continue
		}
		use(part)
	}
	answer, _ := Ask(c, text)
	return answer
}`,
    ],
  },
  Java: {
    short: [
      `    public String reply(String text) {
        return text.length() < 10 ? text : ask(text);
    }`,
      `    public String reply(String text) {
        if (text.length() < 10) {
            log.info("short");
        } else {
            return ask(text);
        }
        return "";
    }`,
      `    public String reply(String text) {
        if (text.length() < 10) return text;
        else return ask(text);
    }`,
      `    public String reply(String text) {
        String clean = text == null ? "" : text.strip();
        if (isShort(clean)) return clean;
        return ask(clean);
    }

    private static boolean isShort(String value) {
        return value.split("\\\\s+").length < 4;
    }`,
      `    public String reply(String text) {
        checkLength(text);
        return ask(text);
    }

    private void checkLength(String text) {
        if (text.length() < 10) {
            throw new IllegalArgumentException("too short");
        }
    }`,
      `    public String reply(String text) {
        return Optional.of(text)
            .map(own -> text.length() < 10 ? text : ask(text))
            .orElse("");
    }`,
      `    public String reply(String text) {
        if (text.length() < 40) {
            if (text.length() < 10) return text;
        }
        return ask(text);
    }`,
      `    public String reply(String text) {
        if (text.length() < 40) {
            if (text.length() > 9) log.info("long");
            else { return text; }
        }
        return ask(text);
    }`,
      `    public String reply(String text) {
        return ask(checked(text));
    }

    private String checked(String text) {
        if (text.length() < 10) throw new ShortText();
        return text;
    }`,
      `    public String reply(String text) {
        check(text);
        return ask(text);
    }

    private void check(String text) {
        if (text.length() >= 10) return;
        throw new ShortText();
    }`,
      `    public String reply(String text) {
        try {
            check(text);
        } catch (ShortText e) {
            return "";
        }
        return ask(text);
    }

    private void check(String text) {
        if (text.length() < 10) throw new ShortText();
    }`,
      `    public String reply(String text) {
        try {
            if (text.length() < 10) throw new ShortText();
            return ask(text);
        } catch (ShortText e) {
            log.info("short");
        }
        return "";
    }`,
      `    public String reply(String text) {
        if (text != null && text.length() < 10) return "";
        return ask(text);
    }`,
      `    public String reply(String text) {
        if (style == null) throw new NoStyle();
        if (text.length() < 10) return "";
        return ask(text);
    }`,
      `    public String reply(String text) {
        if (!valid(text)) return "";
        return ask(text);
    }

    private boolean valid(String text) {
        if (text == null || text.isBlank()) return false;
        return text.length() >= 10;
    }`,
      `    public String reply(String text) {
        switch (text.length()) {
            case 0:
            case 5:
                return "";
            default:
                return ask(text);
        }
    }`,
      `    public String reply(String text) {
        return switch (text.length()) {
            case 0, 1, 2, 3, 4, 5 -> "";
            default -> ask(text);
        };
    }`,
      `    public String reply(String text) {
        switch (mode) {
            case 1:
                log(text);
                break;
            default:
                break;
        }
        if (text.length() < 10) return "";
        return ask(text);
    }`,
      `    public String reply(String text) {
        synchronized (this) {
            if (text.length() < 10) return "";
        }
        return ask(text);
    }`,
      `    public String reply(String text) {
        if (user == null) {
            return "";
        } else if (text.length() < 10) {
            return text;
        }
        return ask(text);
    }`,
      `    public String reply(String text) {
        if (text.length() < 10) {
            if (force) {
                return "a";
            } else {
                return "b";
            }
        }
        return ask(text);
    }`,
      `    public String reply(String text) {
        if (isTooShort(text, 10)) return "";
        return ask(text);
    }

    private static boolean isTooShort(String text, int least) {
        return text.length() < least;
    }`,
    ],
    never: [
      `    public String reply(String text) {
        return ask(text.length() < 10 ? text + " and more" : text);
    }`,
      `    public String reply(String text) {
        checkLength(text);
        return ask(text);
    }

    private void checkLength(String text) {
        if (text.length() < 10) {
            log.warn("too short");
        }
    }`,
      `    public String reply(String text) {
        String own = pad(text);
        return own.length() < 10 ? own : ask(own);
    }`,
      `    public String reply(String text) {
        String title = text.length() < 10 ? text : text.substring(0, 10);
        return ask(title + text);
    }`,
      `    public String reply(String text) {
        if (text.length() < 40) {
            if (text.length() < 3) return text;
        }
        return ask(text);
    }`,
      `    public String reply(String text) {
        try {
            if (text.length() < 10) throw new ShortText();
        } catch (ShortText e) {
            log.info("short");
        }
        return ask(text);
    }`,
      `    public String reply(String text) {
        check(text);
        return ask(text);
    }

    private void check(String text) {
        for (String own : known) {
            if (own.equals(text)) return;
        }
        throw new UnknownText();
    }`,
      `    public String reply(String text) {
        while (text.length() < 10) {
            text = text + ".";
        }
        return ask(text);
    }`,
      `    public String reply(String text) {
        if (text.length() < 10) return ask(text + text);
        return ask(text);
    }`,
      `    public String reply(String text) {
        for (;;) {
            if (text.length() < 10) {
                text = read();
                continue;
            }
            return ask(text);
        }
    }`,
      `    public String reply(String text) {
        do {
            if (text.length() < 10) break;
        } while (false);
        return ask(text);
    }`,
      `    public String reply(String text) {
        boolean isShort = text.length() < 10;
        isShort = false;
        if (isShort) return "";
        return ask(text);
    }`,
      `    public String reply(String text) {
        if (text.length() < 10 && !text.endsWith("?")) return "";
        return ask(text);
    }`,
      `    public String reply(String text) {
        return (loud || text.length() >= 10) ? this.ask(text) : "";
    }`,
      `    public String reply(String text) {
        if (text.length() < 10) {
            if (style != null) return "";
        }
        return ask(text);
    }`,
      `    public String reply(String text) {
        if (text.length() < 10) log.info("a");
        else if (text.length() > 100) log.info("b");
        else return ask(text);
        return ask(text);
    }`,
      `    public String reply(String text) {
        switch (mode) {
            case 1:
                log(text);
                break;
            default:
                if (text.length() < 10) log(text);
        }
        return ask(text);
    }`,
      `    public String reply(String text) {
        if (!isValid(text)) log.warn("short");
        return ask(text);
    }

    private boolean isValid(String text) {
        try {
            validate(text);
            return true;
        } catch (IllegalArgumentException e) {
            return false;
        }
    }

    private void validate(String text) {
        if (text.length() < 10) throw new IllegalArgumentException("short");
    }`,
      `    public String reply(String text) {
        while (text.length() < 10) {
            text = text + " more";
        }
        return ask(text);
    }`,
      `    public String reply(String text) {
        if (text.length() < 10) {
            if (force) {
                return "a";
            }
        }
        return ask(text);
    }`,
      `    public String reply(String text) {
        if (isTooShort(text, least)) return "";
        return ask(text);
    }

    private static boolean isTooShort(String text, int least) {
        return text.length() < least;
    }`,
      `    public String reply(String text) {
        Runnable check = () -> {
            if (text.length() < 10) throw new IllegalStateException("short");
        };
        return ask(text);
    }`,
    ],
  },
  Kotlin: {
    short: [
      `    fun reply(text: String) = if (text.length < 10) text else ask(text)`,
      `    fun reply(text: String): String = when {
        text.length < 10 -> text
        else -> ask(text)
    }`,
      `    fun reply(text: String): String {
        return if (text.length >= 10) {
            ask(text)
        } else {
            text
        }
    }`,
      `    fun reply(text: String): String {
        if (text.isTooShort() || tooShort(text = text)) return text
        return ask(text)
    }

    private fun tooShort(text: String): Boolean = text.length < 10`,
      `    fun reply(text: String): String = when (text.length) {
        in 0..9 -> text
        else -> ask(text)
    }`,
      `    fun reply(text: String): String {
        when (val n = text.length) {
            0, 1, 2 -> return ""
            in 3 until 10 -> {
                log.info("short: $n")
                return text
            }
        }
        return ask(text)
    }`,
      `    fun reply(text: String): String {
        if (text.length !in 10..4000) return text
        return ask(text)
    }`,
      `    fun reply(text: String, least: Int = 10): String {
        if (text.length < least) return text
        return ask(text)
    }`,
      `    fun reply(text: String): String {
        if (isShort(text)) return text
        return ask(text)
    }

    private fun isShort(text: String, least: Int = 10) = text.length < least`,
      `    fun reply(text: String): String = when (text.length) {
        !in 10..100 -> ""
        else -> ask(text)
    }`,
      `    fun reply(text: String): String {
        val trimmed = text.trim().ifEmpty { return "" }
        if (trimmed.length < 10) return trimmed
        return ask(trimmed)
    }`,
      `    fun reply(text: String): String {
        if (isTooShort(text)) return ""
        return ask(text)
    }

    private fun isTooShort(text: String, least: Int = 10) = text.length < least`,
      `    fun reply(text: String): String {
        if (isTooShort(text)) return ""
        return ask(text)
    }

    private fun isTooShort(text: String): Boolean = when {
        text.isBlank() -> true
        text.length < 10 -> true
        else -> false
    }`,
    ],
    never: [
      `    fun reply(text: String): String {
        val title = if (text.length < 10) text else text.take(10)
        return ask(title + text)
    }`,
      `    fun reply(text: String): String = when {
        text.length > 4000 -> text
        else -> ask(text)
    }`,
      `    fun reply(text: String): String {
        if (!force && text.length < 10) return text
        return ask(text)
    }`,
      `    fun reply(text: String): String = when (text.length) {
        in 0..2 -> text
        in 3..4000 -> ask(text)
        else -> ""
    }`,
      `    fun reply(text: String): String = when (text.length) {
        in limits -> text
        else -> ask(text)
    }`,
      `    fun reply(text: String): String {
        if (isShort(text, 3)) return text
        return ask(text)
    }

    private fun isShort(text: String, least: Int = 10) = text.length < least`,
      `    fun reply(text: String, least: Int = settings.least): String {
        if (text.length < least) return text
        return ask(text)
    }`,
      `    fun reply(text: String, least: Int = 10): String {
        var most = least
        if (text.length < most - 9) return text
        return ask(text)
    }`,
      `    fun reply(text: String): String {
        val own = text.ifBlank { "Hello there, how are you today?" }
        return ask(own)
    }`,
      `    fun reply(text: String): String = when (text.length) {
        in limits -> ""
        else -> ask(text)
    }`,
      `    fun reply(text: String): String = when (text.length) {
        limit -> ""
        else -> ask(text)
    }`,
      `    fun reply(text: String): String {
        if (isTooShort(text, 2)) return ""
        return ask(text)
    }

    private fun isTooShort(text: String, least: Int = 10) = text.length < least`,
      `    fun reply(text: String): String {
        val size = when (text.length) {
            in 0..9 -> "s"
            else -> "l"
        }
        return ask(text + size)
    }`,
    ],
  },
  'C#': {
    short: [
      `    public async Task<string> ReplyAsync(string text) =>
        text.Length < 10 ? text : await AskAsync(text);`,
      `    public async Task<string> ReplyAsync(string text)
    {
        if (TooShort(text)) return text;
        return await AskAsync(text);
    }

    private static bool TooShort(string text) => text.Length < 10;`,
      `    public async Task<string> ReplyAsync(string text)
    {
        var answer = text;
        if (text.Length >= 10)
        {
            answer = await AskAsync(text);
        }
        return answer;
    }`,
      `    public async Task<string> ReplyAsync(string text)
    {
        ArgumentOutOfRangeException.ThrowIfLessThan(text.Length, 10);
        return await AskAsync(text);
    }`,
      `    public async Task<string> ReplyAsync(string text)
    {
        return text.Length switch
        {
            0 => "",
            < 10 => text,
            _ => await AskAsync(text),
        };
    }`,
      `    public async Task<string> ReplyAsync(string text) => text.Length switch
    {
        >= 10 and < 4000 => await AskAsync(text),
        _ => text,
    };`,
      `    public async Task<string> ReplyAsync(string text)
    {
        if (text is not { Length: >= 10 }) return text;
        return await AskAsync(text);
    }`,
      `    public async Task<string> ReplyAsync(string text)
    {
        switch (text.Length)
        {
            case < 10:
                return text;
            default:
                return await AskAsync(text);
        }
    }`,
      `    public async Task<string> ReplyAsync(string text, int least = 10)
    {
        if (text.Length < least) return text;
        return await AskAsync(text);
    }`,
      `    public async Task<string> ReplyAsync(string text)
    {
        if (text is null or { Length: < 10 }) return "";
        return await AskAsync(text);
    }`,
      `    public async Task<string> ReplyAsync(string text)
    {
        return text switch
        {
            { Length: < 10 } => text,
            _ => await AskAsync(text),
        };
    }`,
      `    public async Task<string> ReplyAsync(string text)
    {
        lock (gate)
        {
            if (text.Length < 10) throw new ArgumentException("short");
        }
        return await AskAsync(text);
    }`,
      `    public async Task<string> ReplyAsync(string text)
    {
        switch (text.Length)
        {
            case 0:
            case < 10:
                return "";
            default:
                break;
        }
        return await AskAsync(text);
    }`,
      `    public async Task<string> ReplyAsync(string text)
    {
        var own = text.Length switch
        {
            < 10 => throw new ArgumentException("short"),
            _ => text,
        };
        return await AskAsync(own);
    }`,
    ],
    never: [
      `    public async Task<string> ReplyAsync(string text)
    {
        var style = text.Length < 10 ? "short" : "long";
        return await AskAsync(text);
    }`,
      `    public async Task<string> ReplyAsync(string text)
    {
        return text.Length switch
        {
            < 3 => text,
            > 4000 => "",
            _ => await AskAsync(text),
        };
    }`,
      `    public async Task<string> ReplyAsync(string text)
    {
        return text.Length switch
        {
            < 10 when !force => text,
            _ => await AskAsync(text),
        };
    }`,
      `    public async Task<string> ReplyAsync(string text)
    {
        if (text is { Length: < 10 } && !force) return "";
        return await AskAsync(text);
    }`,
      `    public async Task<string> ReplyAsync(string text)
    {
        var kind = text.Length switch { < 10 => "short", _ => "long" };
        return await AskAsync(text);
    }`,
    ],
  },
  Ruby: {
    short: [
      `  def reply(text)
    text.length < 10 ? text : ask(text)
  end`,
      `  def reply(text)
    text.length >= 10 ? ask(text) : text
  end`,
      `  def reply(text)
    ask(text) unless text.length < 10
  end`,
      `  def reply(text)
    ask(text) if text.length >= 10
  end`,
      `  def reply(text)
    if text.length < 10
      text
    else
      ask(text)
    end
  end`,
      `  def reply(text)
    return text if too_short?(text)

    ask(text)
  end

  def too_short?(text)
    text.split.size < 4
  end`,
      `  def reply(text)
    check text
    ask(text)
  end

  def check(text)
    raise ArgumentError, "short" if text.length < 10
  end`,
      `  def reply(text)
    text.length >= 10 && ask(text)
  end`,
      `  def reply(text)
    case text.length
    when 0..9 then text
    else ask(text)
    end
  end`,
      `  def reply(text)
    case text.length
    when 0, 1
      ""
    when 2...10
      text
    else
      ask(text)
    end
  end`,
      `  def reply(text)
    return text if text.length.between?(0, 9)

    ask(text)
  end`,
      `  def reply(text)
    return text if (0..9).cover?(text.length)

    ask(text)
  end`,
      `  def reply(text)
    return text unless (10..).include?(text.strip.size)

    ask(text)
  end`,
      `  def reply(text, least = 10)
    return text if text.length < least

    ask(text)
  end`,
      `  def reply(text, least: 10)
    return text if text.length < least

    ask(text)
  end`,
      `  def reply(text)
    case text
    in "" then ""
    in String if text.length < 10 then text
    else ask(text)
    end
  end`,
      `  def reply(text)
    case
    when text.length < 10 then text
    else ask(text)
    end
  end`,
      `  def reply(text)
    return text unless (10..).include?(text.length)
    ask(text)
  end`,
      `  def reply(text)
    raise ArgumentError, "short" unless text.length.between?(10, 100)
    ask(text)
  end`,
    ],
    never: [
      `  def reply(text)
    title = text.length < 10 ? text : text[0, 10]
    ask(title + text)
  end`,
      `  def reply(text)
    begin
      raise "short" if text.length < 10
    rescue StandardError
      log
    end
    ask(text)
  end`,
      `  def reply(text)
    text = text.ljust(40) if text.length < 10
    ask(text)
  end`,
      `  def reply(text)
    return text if text.size < 10 && !text.end_with?("?")

    ask(text)
  end`,
      `  def reply(text)
    ask(text) if force || text.length >= 10
  end`,
      `  def reply(text)
    case text.length
    when 0..2 then text
    when 3..4000 then ask(text)
    end
  end`,
      `  def reply(text, least = 10)
    least = 3 if quick?
    return text if text.length < least

    ask(text)
  end`,
      `  def reply(text)
    return text if (0..9).cover?(text.length) && !force
    ask(text)
  end`,
      `  def reply(text)
    case text.length
    when 0..9 then puts "short"
    end
    ask(text)
  end`,
      `  def reply(text)
    kind = case text.length
           when 0..9 then "short"
           else "long"
           end
    ask(text)
  end`,
    ],
  },
  PHP: {
    short: [
      `    public function reply(string $text): string
    {
        return strlen($text) < 10 ? $text : $this->ask($text);
    }`,
      `    public function reply(string $text): string
    {
        return match (true) {
            strlen($text) < 10 => $text,
            default => $this->ask($text),
        };
    }`,
      `    public function reply(string $text): string
    {
        if ($this->isShort($text)) {
            return $text;
        }
        return $this->ask($text);
    }

    private function isShort(string $text): bool
    {
        return mb_strlen($text) < 10;
    }`,
      `    public function reply(string $text): string
    {
        switch (true) {
            case strlen($text) < 10:
                return $text;
            default:
                return $this->ask($text);
        }
    }`,
      `    public function reply(string $text, int $least = 10): string
    {
        if (strlen($text) < $least) return $text;
        return $this->ask($text);
    }`,
      `    public function reply(string $text): string
    {
        switch (strlen($text)) {
            case 0:
            case 1:
            case 2:
            case 3:
            case 4:
            case 5:
                return '';
        }
        return $this->ask($text);
    }`,
      `    public function reply(string $text): string
    {
        if ($this->off) {
            return '';
        } elseif (strlen($text) < 10) {
            return $text;
        }
        return $this->ask($text);
    }`,
    ],
    never: [
      `    public function reply(string $text): string
    {
        $style = strlen($text) < 10 ? 'short' : 'long';
        return $this->ask($text);
    }`,
      `    public function reply(string $text): string
    {
        $kind = match (true) {
            strlen($text) < 10 => 'short',
            default => 'long',
        };
        return $this->ask($text . $kind);
    }`,
      `    public function reply(string $text): string
    {
        foreach ($this->rules as $rule) {
            if (strlen($text) < 10) continue;
            $rule->run($text);
        }
        return $this->ask($text);
    }`,
    ],
  },
  Rust: {
    short: [
      `pub async fn reply(client: &Client, text: &str) -> Result<String, Error> {
    if text.len() < 10 {
        Ok(text.to_string())
    } else {
        ask(client, text).await
    }
}`,
      `pub async fn reply(client: &Client, text: &str) -> Result<String, Error> {
    check(text)?;
    ask(client, text).await
}

fn check(text: &str) -> Result<(), Error> {
    if text.len() < 10 {
        return Err(Error::Short);
    }
    Ok(())
}`,
      `pub async fn reply(client: &Client, text: &str) -> Result<String, Error> {
    let answer = if is_short(text) { text.to_string() } else { ask(client, text).await? };
    Ok(answer)
}

fn is_short(text: &str) -> bool {
    text.chars().count() < 10
}`,
      `pub async fn reply(client: &Client, text: &str) -> Result<String, Error> {
    if let Err(e) = check(text) {
        return Err(e);
    }
    ask(client, text).await
}

fn check(text: &str) -> Result<(), Error> {
    if text.len() < 10 { Err(Error::Short) } else { Ok(()) }
}`,
      `pub async fn reply(client: &Client, text: &str) -> Result<String, Error> {
    check(text).map_err(|e| Error::Bad(e))?;
    ask(client, text).await
}

fn check(text: &str) -> Result<(), String> {
    if text.len() >= 10 {
        return Ok(());
    }
    Err("short".into())
}`,
      `pub async fn reply(client: &Client, text: &str) -> Result<String, Error> {
    match text.len() {
        0..=9 => Ok(String::new()),
        _ => ask(client, text).await,
    }
}`,
      `pub async fn reply(client: &Client, text: &str) -> Result<String, Error> {
    match text.split_whitespace().count() {
        0 | 1 => return Ok(String::new()),
        n if n < 4 => return Err(Error::Short(n)),
        _ => {}
    }
    ask(client, text).await
}`,
      `pub async fn reply(client: &Client, text: &str) -> Result<String, Error> {
    if !(10..4000).contains(&text.len()) {
        return Err(Error::Length);
    }
    ask(client, text).await
}`,
      `pub async fn reply(client: &Client, text: &str) -> Result<String, Error> {
    if matches!(text.len(), 0..=9) {
        return Err(Error::Short);
    }
    ask(client, text).await
}`,
      `pub async fn reply(client: &Client, text: &str) -> Result<String, Error> {
    match check(text) {
        Ok(_) => ask(client, text).await,
        Err(e) => Err(e),
    }
}

fn check(text: &str) -> Result<(), Error> {
    if text.len() < 10 { return Err(Error::Short); }
    Ok(())
}`,
      `pub async fn reply(client: &Client, text: &str) -> Result<String, Error> {
    check(text).unwrap();
    ask(client, text).await
}

fn check(text: &str) -> Result<(), Error> {
    if text.len() < 10 { return Err(Error::Short); }
    Ok(())
}`,
      `pub async fn reply(client: &Client, text: &str) -> Result<String, Error> {
    match text.len() < 10 {
        true => Err(Error::Short),
        false => ask(client, text).await,
    }
}`,
      `pub async fn reply(client: &Client, text: &str) -> Result<String, Error> {
    let own = match text.len() {
        0..=9 => return Err(Error::Short),
        _ => text,
    };
    ask(client, own).await
}`,
    ],
    never: [
      `pub async fn reply(client: &Client, text: &str) -> Result<String, Error> {
    let _ = check(text);
    ask(client, text).await
}

fn check(text: &str) -> Result<(), Error> {
    if text.len() < 10 {
        return Err(Error::Short);
    }
    Ok(())
}`,
      `pub async fn reply(client: &Client, text: &str) -> Result<String, Error> {
    check(text).ok();
    ask(client, text).await
}

fn check(text: &str) -> Result<(), String> {
    if text.len() < 10 {
        return Err("short".into());
    }
    Ok(())
}`,
      `pub async fn reply(client: &Client, text: &str) -> Result<String, Error> {
    match text.len() {
        0..=9 if strict => Ok(String::new()),
        _ => ask(client, text).await,
    }
}`,
      `pub async fn reply(client: &Client, text: &str) -> Result<String, Error> {
    match check(text) {
        Ok(_) => {}
        Err(e) => warn!("short {e}"),
    }
    ask(client, text).await
}

fn check(text: &str) -> Result<(), Error> {
    if text.len() < 10 { return Err(Error::Short); }
    Ok(())
}`,
      `pub async fn reply(client: &Client, text: &str) -> Result<String, Error> {
    match (text.len(), force) {
        (0..=9, false) => return Err(Error::Short),
        _ => {}
    }
    ask(client, text).await
}`,
      `pub async fn reply(client: &Client, text: &str) -> Result<String, Error> {
    let kind = match text.len() {
        0..=9 => "short",
        _ => "long",
    };
    ask(client, text).await
}`,
    ],
  },
  Swift: {
    short: [
      `    func reply(to text: String) async throws -> String {
        return text.count < 10 ? text : try await ask(text)
    }`,
      `    func reply(to text: String) async throws -> String {
        try validate(text)
        return try await ask(text)
    }

    private func validate(_ text: String) throws {
        guard text.count >= 10 else { throw AskError.short }
    }`,
      `    func reply(to text: String) async throws -> String {
        guard isLong(text) else { return text }
        return try await ask(text)
    }

    private func isLong(_ text: String) -> Bool { text.count >= 10 }`,
      `    func reply(to text: String) async throws -> String {
        switch text.count {
        case 0..<10: return ""
        default: return try await ask(text)
        }
    }`,
      `    func reply(to text: String) async throws -> String {
        switch text.count {
        case ...3: return ""
        case let n where n < 10:
            throw AskError.short
        default: break
        }
        return try await ask(text)
    }`,
      `    func reply(to text: String, least: Int = 10) async throws -> String {
        guard text.count >= least else { return text }
        return try await ask(text)
    }`,
      `    func reply(to text: String) async throws -> String {
        switch text.count {
        case 10...: return try await ask(text)
        default: return ""
        }
    }`,
      `    func reply(to text: String) async throws -> String {
        if case 0..<10 = text.count { return "" }
        return try await ask(text)
    }`,
      `    func reply(to text: String) async throws -> String {
        if (0..<10).contains(text.count) { return "" }
        return try await ask(text)
    }`,
      `    func reply(to text: String) async throws -> String {
        guard 10...100 ~= text.count else { return "" }
        return try await ask(text)
    }`,
      `    func reply(to text: String) async throws -> String {
        guard let user, text.count >= 10 else { return "" }
        return try await ask(text)
    }`,
    ],
    never: [
      `    func reply(to text: String) async throws -> String {
        try? validate(text)
        return try await ask(text)
    }

    private func validate(_ text: String) throws {
        guard text.count >= 10 else { throw AskError.short }
    }`,
      `    func reply(to text: String) async throws -> String {
        switch text.count {
        case ..<3: return ""
        case 3...4000: return try await ask(text)
        default: return ""
        }
    }`,
      `    func reply(to text: String) async throws -> String {
        switch text.count {
        case 0..<10 where !force: return ""
        default: return try await ask(text)
        }
    }`,
      `    func reply(to text: String) async throws -> String {
        switch text.count {
        case 0..<10: print("short")
        default: break
        }
        return try await ask(text)
    }`,
    ],
  },
  Dart: {
    short: [
      `  Future<String> reply(String text) async => text.length < 10 ? text : await ask(text);`,
      `  Future<String> reply(String text) async {
    if (_isShort(text)) return text;
    return ask(text);
  }

  bool _isShort(String text) => text.trim().length < 10;`,
      `  Future<String> reply(String text) async {
    final own = text.trim();
    if (own.length >= 10) return ask(own);
    return '';
  }`,
      `  Future<String> reply(String text) async => switch (text.length) {
    < 10 => text,
    _ => await ask(text),
  };`,
      `  Future<String> reply(String text) async {
    switch (text.length) {
      case < 10:
        return '';
      default:
        return ask(text);
    }
  }`,
      `  Future<String> reply(String text, {int least = 10}) async {
    if (text.length < least) return text;
    return ask(text);
  }`,
      `  Future<String> reply(String text) async {
    return switch (text.length) {
      >= 10 && < 100 => await ask(text),
      _ => text,
    };
  }`,
      `  Future<String> reply(String text) async {
    switch (text.length) {
      case < 10:
        return text;
      default:
        return ask(text);
    }
  }`,
    ],
    never: [
      `  Future<String> reply(String text) async {
    final style = text.length < 10 ? 'short' : 'long';
    return ask(text);
  }`,
      `  Future<String> reply(String text) async {
    final kind = switch (text.length) { < 10 => 'short', _ => 'long' };
    return ask(text);
  }`,
    ],
  },
  Elixir: {
    short: [
      `  def reply(text) do
    if String.length(text) < 10, do: text, else: ask(text)
  end`,
      `  def reply(text) do
    if String.length(text) >= 10 do
      ask(text)
    end
  end`,
      `  def reply(text) do
    cond do
      String.length(text) < 10 -> text
      true -> ask(text)
    end
  end`,
      `  def reply(text) when byte_size(text) >= 10, do: ask(text)
  def reply(text), do: text`,
      `  def reply(text) when is_binary(text) and byte_size(text) < 10, do: text
  def reply(text), do: ask(text)`,
      `  def reply(text) do
    with :ok <- check(text), do: ask(text)
  end

  defp check(text) when byte_size(text) < 10, do: {:error, :short}
  defp check(_text), do: :ok`,
      `  def reply(text) do
    if short?(text) do
      text
    else
      ask(text)
    end
  end

  defp short?(text), do: String.length(text) < 10`,
      `  def reply(text) do
    with :ok <- check(text), do: ask(text)
  end

  defp check(nil), do: {:error, :none}
  defp check(text) when byte_size(text) >= 10, do: :ok
  defp check(_), do: {:error, :short}`,
      `  def reply(text) do
    text = check!(text)
    ask(text)
  end

  defp check!(text) when byte_size(text) < 10, do: raise(ArgumentError, "short")
  defp check!(text), do: text`,
      `  def reply(text) do
    case String.length(text) do
      n when n < 10 -> text
      _ -> ask(text)
    end
  end`,
      `  def reply(text) do
    case String.length(text) do
      0 -> ""
      n when n in 1..9 ->
        text
      _ ->
        ask(text)
    end
  end`,
      `  def reply(text) do
    text
    |> String.split()
    |> length()
    |> case do
      n when n < 3 -> text
      _ -> ask(text)
    end
  end`,
      `  def reply(text, least \\\\ 10) do
    if String.length(text) < least, do: text, else: ask(text)
  end`,
      `  def reply(text) do
    case check(text) do
      :ok -> ask(text)
      {:error, reason} -> {:error, reason}
    end
  end

  defp check(text) do
    if String.length(text) < 10, do: {:error, :short}, else: :ok
  end`,
      `  def reply(text) do
    :ok = check(text)
    ask(text)
  end

  defp check(text) do
    if String.length(text) < 10, do: {:error, :short}, else: :ok
  end`,
      `  def reply(text) do
    with true <- String.length(text) >= 10 do
      ask(text)
    end
  end`,
      `  def reply(text) do
    text
    |> String.length()
    |> case do
      n when n in 0..9 -> text
      _ -> ask(text)
    end
  end`,
    ],
    never: [
      `  def reply(text, style \\\\ :plain)
  def reply(text, :loud) when byte_size(text) < 10, do: text
  def reply(text, _style), do: ask(text)`,
      `  def reply(text) do
    check(text)
    ask(text)
  end

  defp check(text) when byte_size(text) < 10, do: {:error, :short}
  defp check(_text), do: :ok`,
      `  def reply(text) do
    with :ok <- check(text), do: ask(text)
  end

  defp check(<<"ping", _::binary>>), do: :ok
  defp check(_text), do: {:error, :unknown}`,
      `  def reply(text) do
    with :ok <- check(text), do: ask(text)
  end

  defp check(text) when text in @known, do: :ok
  defp check(_text), do: {:error, :unknown}`,
      `  defmodule Other do
    def check(text) when byte_size(text) < 10, do: {:error, :short}
    def check(_text), do: :ok
  end

  def reply(text) do
    with :ok <- check(text), do: ask(text)
  end

  defp check(_text), do: :ok`,
      `  def reply(text) do
    if not force?() and String.length(text) < 10, do: text, else: ask(text)
  end`,
      `  def reply(text) do
    case String.length(text) do
      n when n < 3 -> text
      _ -> ask(text)
    end
  end`,
      `  def reply(text) do
    result = check(text)
    Logger.info(inspect(result))
    ask(text)
  end

  defp check(text) do
    if String.length(text) < 10, do: {:error, :short}, else: :ok
  end`,
      `  def reply(text) do
    case String.length(text) do
      n when n < 10 and not force -> text
      _ -> ask(text)
    end
  end`,
      `  def reply(text) do
    kind =
      case String.length(text) do
        n when n < 10 -> :short
        _ -> :long
      end

    Logger.info(kind)
    ask(text)
  end`,
    ],
  },
};
describe.each(Object.entries(FUNCTIONS))(
  'the length of a text in a function above the call: %s',
  (name, { short, never }) => {
    const { file, code, test, more } = ABOVE[name];
    const isProof = (own: string, q: string) => {
      const files = {
        ...more,
        [file]: code.replace('…', () => own),
        [test[0]]: test[1].replaceAll('…', q),
      };
      return verdictsOf({ files, file })['CL-TEST'] === `present ${test[0]}`;
    };
    it.each(short)('ends it when it is too short: %s', (own) => {
      expect([SHORT, LONG].map((q) => isProof(own, q))).toEqual([false, true]);
    });
    it.each(never)('ends nothing: %s', (own) => {
      expect([SHORT, LONG].map((q) => isProof(own, q))).toEqual([true, true]);
    });
  }
);

/** A limit that the test may set: a written default holds when it does not. */
const DEFAULTS: Record<string, [string, string, string]> = {
  Kotlin: [
    '    fun reply(text: String, least: Int = 10): String {\n        if (text.length < least) return text\n        return ask(text)\n    }',
    'reply("Hello", 3)',
    'reply("Hello", least = 3)',
  ],
  'C#': [
    '    public async Task<string> ReplyAsync(string text, int least = 10)\n    {\n        if (text.Length < least) return text;\n        return await AskAsync(text);\n    }',
    'ReplyAsync("Hello", 3)',
    'ReplyAsync("Hello", least: 3)',
  ],
  Ruby: [
    '  def reply(text, least: 10)\n    return text if text.length < least\n\n    ask(text)\n  end',
    'reply("Hello", least: 3)',
    'reply("Hello", **more)',
  ],
  PHP: [
    '    public function reply(string $text, int $least = 10): string\n    {\n        if (strlen($text) < $least) return $text;\n        return $this->ask($text);\n    }',
    "reply('Hello', 3)",
    "reply('Hello', least: 3)",
  ],
  Swift: [
    '    func reply(to text: String, least: Int = 10) async throws -> String {\n        guard text.count >= least else { return text }\n        return try await ask(text)\n    }',
    'reply(to: "Hello", least: 3)',
    'reply(to: "Hello", least: limit)',
  ],
  Dart: [
    '  Future<String> reply(String text, {int least = 10}) async {\n    if (text.length < least) return text;\n    return ask(text);\n  }',
    "reply('Hello', least: 3)",
    "reply('Hello', least: limit)",
  ],
  Elixir: [
    '  def reply(text, least \\\\ 10) do\n    if String.length(text) < least, do: text, else: ask(text)\n  end',
    'reply("Hello", 3)',
    'reply("Hello", limit)',
  ],
};
describe.each(Object.entries(DEFAULTS))(
  'a limit with a written default: %s',
  (name, [own, ...calls]) => {
    const { file, code, test, more } = ABOVE[name];
    it.each(calls)('is not that when the test gives another: %s', (call) => {
      const files = {
        ...more,
        [file]: code.replace('…', () => own),
        [test[0]]: test[1]
          .replace(/\b[rR]eply(?:Async)?\((?:to: )?(["'])…\1\)/, () => call)
          .replaceAll('…', 'a'),
      };
      expect(files[test[0]]).toContain(call);
      expect(verdictsOf({ files, file })['CL-TEST']).toBe(`present ${test[0]}`);
    });
  }
);
it('knows no limit that a constructor may get', () => {
  const { file, code, test } = ABOVE.Kotlin;
  const reply =
    '    fun reply(text: String): String {\n        if (text.length < least) return text\n        return ask(text)\n    }';
  const files = {
    [file]: code
      .replace(
        /^class Asker\(([^)]*)\)/m,
        'class Asker($1, val least: Int = 10)'
      )
      .replace('…', () => reply),
    [test[0]]: test[1]
      .replaceAll('…', SHORT)
      .replace('(client)', '(client, 3)'),
  };
  expect(files[file]).toContain('least: Int = 10');
  expect(verdictsOf({ files, file })['CL-TEST']).toBe(`present ${test[0]}`);
});

describe('a limit or a check of another file', () => {
  const LIMITS = 'src/main/java/shop/Limits.java';
  const limits = (body: string, name = 'Limits') =>
    `package shop;\n\npublic class ${name} {\n${body}\n}\n`;
  const CHECK =
    'static void check(String text) {\nif (text.length() < 10) throw new ShortText();\n}';
  const isProof = (line: string, others: Record<string, string>) => {
    const { file, code, test } = ABOVE.Java;
    const own = `    public String reply(String text) {\n${line}\nreturn ask(text);\n}`;
    const files = {
      ...others,
      [file]: code.replace('…', () => own),
      [test[0]]: test[1].replaceAll('…', SHORT),
    };
    return verdictsOf({ files, file })['CL-TEST'] === `present ${test[0]}`;
  };
  const BY_LIMIT = 'if (text.length() < Limits.LEAST) return "";';
  it.each([
    [BY_LIMIT, 'static final int LEAST = 10;'],
    ['Limits.check(text);', CHECK],
  ])('ends the function: %s, %s', (line, body) => {
    expect(isProof(line, { [LIMITS]: limits(body) })).toBe(false);
  });
  it.each([
    [BY_LIMIT, 'static int LEAST = 10;\nvoid load() { LEAST = read(); }', ''],
    [BY_LIMIT, 'int LEAST = 10;\nvoid set(int n) { this.LEAST = n; }', ''],
    [BY_LIMIT, 'static final int LEAST = 10;', 'static final int LEAST = 2;'],
    ['Limits.check(text);', CHECK, 'static void check(String text) {\n}'],
  ])('is not known: %s, %s, %s', (line, body, other) => {
    const files = {
      [LIMITS]: limits(body),
      'src/main/java/shop/Other.java': limits(other, 'Other'),
    };
    expect(isProof(line, files)).toBe(true);
  });
});

/** Per language: what stands in a test in place of its line with the call. A
 * text that is too short is all that it gives, or perhaps it is not. */
const TESTS: Record<string, { short: string[]; perhaps: string[] }> = {
  Go: {
    short: [
      'if got := Reply(fake, "Hello"); got != "" {',
      'text := "Hello"\nif got := Reply(fake, text); got != "" {',
      'for _, text := range []string{"a", "Hello"} {\nReply(fake, text)\n}\nif bad {',
      'tests := []struct{ name, text string }{\n{"a long name of a case", "Hello"},\n{name: "b", text: "Hi"},\n}\nfor _, tt := range tests {\nReply(fake, tt.text)\n}\nif bad {',
    ],
    perhaps: [
      'Reply(fake, "Hello")\nif got := Reply(fake, "Hello, how are you?"); got != "" {',
      'text := "Hello"\ntext += more\nif got := Reply(fake, text); got != "" {',
      'text := "Hello"\ntext = strings.Repeat(text, 20)\nif got := Reply(fake, text); got != "" {',
      'text := "Hello"\nif data, err := os.ReadFile("a.txt"); err == nil {\ntext = string(data)\n}\nif got := Reply(fake, text); got != "" {',
      'if got := Reply(fake, "Hello" + more); got != "" {',
      'if got := Reply(fake, "Hello" +\n"how are you?"); got != "" {',
      'if got := Reply(fake, `Hello\nHow are you?`); got != "" {',
      'for _, text := range []string{"Hello", more} {\nReply(fake, text)\n}\nif bad {',
      'for name, text := range map[string]string{"Hello": more} {\nReply(fake, text)\n}\nif bad {',
      'tests := []struct{ name, text string }{\n{"a", "Hello"},\n{name: "b", text: "Hello, how are you?"},\n}\nfor _, tt := range tests {\nReply(fake, tt.text)\n}\nif bad {',
    ],
  },
  Java: {
    short: [
      'new Asker(client).reply("Hello");',
      'final String text = "Hello";\nnew Asker(client).reply(text);',
      'for (String text : List.of("Hello", "Hi")) {\nnew Asker(client).reply(text);\n}',
    ],
    perhaps: [
      'new Asker(client).reply("Hello".repeat(20));',
      'new Asker(client).reply("Hello".concat(more));',
      'new Asker(client).reply("%s!".formatted(more));',
      'new Asker(client).reply(isLong ? more : "Hello");',
      'String text = """\n    Hello\n    How are you?\n    """;\nnew Asker(client).reply(text);',
      'String text = "Hello";\nwhile (text.length() < 100) text = text + text;\nnew Asker(client).reply(text);',
      'var text = new StringBuilder("Hello");\ntext.append(more);\nnew Asker(client).reply(text.toString());',
      'for (String text : List.of("Hello", more)) {\nnew Asker(client).reply(text);\n}',
    ],
  },
  Kotlin: {
    short: [
      'listOf("Hello", "Hi").forEach { Asker(client).reply(it) }',
      'listOf("Hello", "Hi").forEach { text -> Asker(client).reply(text) }',
    ],
    perhaps: [
      'Asker(client).reply("Hello $name")',
      'Asker(client).reply("Hello".padEnd(40))',
      'listOf("Hello", "Hello, how are you?").forEach { Asker(client).reply(it) }',
      'listOf("Hello").plus(more).forEach { text -> Asker(client).reply(text) }',
      'val text = buildString { append("Hello"); append(more) }\nAsker(client).reply(text)',
    ],
  },
  'C#': {
    short: [
      'foreach (var text in new[] { "Hello", "Hi" })\n{\nawait new Asker(client).ReplyAsync(text);\n}',
    ],
    perhaps: [
      'await new Asker(client).ReplyAsync($"Hello {name}");',
      'await new Asker(client).ReplyAsync(string.Concat("Hello", more));',
      'foreach (var text in new[] { "Hello", more })\n{\nawait new Asker(client).ReplyAsync(text);\n}',
    ],
  },
  Ruby: {
    short: ['["Hello", "Hi"].each { |text| Asker.new.reply(text) }'],
    perhaps: [
      'Asker.new.reply("Hello" * 20)',
      'Asker.new.reply("Hello #{name}")',
      'text = +"Hello"\ntext << more\nAsker.new.reply(text)',
      'text = <<~TEXT\n  Hello\n  How are you?\nTEXT\nAsker.new.reply(text)',
      '{ "Hello" => more }.each { |name, text| Asker.new.reply(text) }',
    ],
  },
  PHP: {
    short: [
      "foreach (['Hello', 'Hi'] as $text) {\n(new Asker($this->client))->reply($text);\n}",
    ],
    perhaps: [
      "(new Asker($this->client))->reply('Hello' . $more);",
      '(new Asker($this->client))->reply("Hello $name");',
      "$text = 'Hello';\n$text .= $more;\n(new Asker($this->client))->reply($text);",
    ],
  },
  Rust: {
    short: [
      'for text in ["Hello", "Hi"] {\nreply(&client(), text).await.unwrap();\n}',
    ],
    perhaps: [
      'reply(&client(), &format!("Hello {}", name)).await.unwrap();',
      'reply(&client(), &"Hello".repeat(20)).await.unwrap();',
      'let mut text = String::from("Hello");\ntext.push_str(more);\nreply(&client(), &text).await.unwrap();',
      'for (text, want) in [("Hello", 1), (more, 2)] {\nreply(&client(), text).await.unwrap();\n}',
    ],
  },
  Swift: {
    short: [
      'for text in ["Hello", "Hi"] {\n_ = try await Asker().reply(to: text)\n}\nlet reply = ""',
    ],
    perhaps: [
      'let reply = try await Asker().reply(to: "Hello \\(name)")',
      'let reply = try await Asker().reply(to: String(repeating: "Hello", count: 40))',
    ],
  },
  Dart: {
    short: [
      "for (final text in ['Hello', 'Hi']) {\nawait Asker().reply(text);\n}",
    ],
    perhaps: [
      "await Asker().reply('Hello' * 20);",
      "await Asker().reply('Hello $name');",
      "await Asker().reply('Hello, '\n'how are you?');",
      "var text = 'Hello';\nif (isLong) text = more;\nawait Asker().reply(text);",
    ],
  },
  Elixir: {
    short: [
      '"Hello" |> Shop.Ask.reply()',
      'for text <- ["Hello", "Hi"] do\n  Shop.Ask.reply(text)\nend',
    ],
    perhaps: [
      'Shop.Ask.reply("Hello" <> more)',
      'Shop.Ask.reply("Hello #{name}")',
      'Shop.Ask.reply(String.duplicate("Hello", 20))',
      '"Hello" |> String.duplicate(20) |> Shop.Ask.reply()',
    ],
  },
};
describe.each(Object.entries(TESTS))(
  'the text that a test gives to a function: %s',
  (name, { short, perhaps }) => {
    const { file, code, test, more } = ABOVE[name];
    const isProof = (lines: string) => {
      const files = {
        ...more,
        [file]: code.replace('…', () => FUNCTIONS[name].short[0]),
        [test[0]]: test[1]
          .replace(/^( *|\t*)\S.*….*$/m, (_, by) => lines.replace(/^/gm, by))
          .replaceAll('…', 'a'),
      };
      return verdictsOf({ files, file })['CL-TEST'] === `present ${test[0]}`;
    };
    it.each(short)('is too short: %s', (lines) => {
      expect(isProof(lines)).toBe(false);
    });
    it.each(perhaps)('may be long enough: %s', (lines) => {
      expect(isProof(lines)).toBe(true);
    });
  }
);

/** The largest function that is read: 20 KB. */
const fill = (part: string, size = 19_000) => part.repeat(size / part.length);
const many = (n: number, part: (i: number) => string) =>
  Array.from({ length: n }, (_, i) => part(i)).join('');
const codeFor = (file: string, text: string) => {
  const [{ lexed }] = unitsOf([{ file, text }]);
  return codeOf({ file, text: lexed.uncommented, lexed });
};
const stopsBefore = (file: string, text: string) =>
  stopsOf({ code: codeFor(file, text), at: text.lastIndexOf('q(x)') });

it.each([
  ['a.go', 'func ask(x string) {\n', 'if len(x) < 9 { return }\n'],
  ['a.go', 'func ask(x string) {\n', 'if len(x) < 9 {\n'],
  ['a.go', 'func ask(x string) {\n', 'len(x) < 9 && '],
  ['a.go', 'func ask(x string) {\n', '(len('],
  ['a.java', 'String ask(String x) {\n', 'x.length() < 9 ? 1 : '],
  ['a.java', 'String ask(String x) {\n', 'f(x.trim().'],
  ['a.java', 'String ask(String x) {\n', 'String y = x.trim();\n'],
  ['a.kt', 'fun ask(x: String) {\n', 'when {\n x.length < 9 -> '],
  ['a.kt', 'fun ask(x: String) {\n', 'x.split('],
  ['a.kt', 'fun ask(x: String) {\n', 'x.length in 1..'],
  ['a.swift', 'func ask(x: String) {\n', '{'],
  ['a.rb', 'def ask(x)\n', 'return if x.size < 9\n'],
  ['a.rb', 'def ask(x)\n', 'x.size < 9 or '],
  ['a.rs', 'fn ask(x: &str) {\n', '::<'],
  ['a.php', '<?php\nfunction ask($x) {\n', 'if (strlen($x) < 9) '],
])('stays fast on a function full of: %s, %j, %j', (file, head, part) => {
  const text = `${head}${fill(part)}\nq(x)\n`;
  expect(timeOf(() => stopsBefore(file, text))).toBeLessThan(4_000);
});
const HELPERS = many(
  400,
  (i) =>
    `func f${i}(x string) bool {\nreturn f${i + 1}(x) || f${i + 2}(x) || len(x) == ${i * 3}\n}\n`
);
it.each([
  ['windows', 'a.go', '', (i: number) => `if len(x) == ${i * 3} {return}\n`],
  [
    'constants',
    'a.go',
    many(2_000, (i) => `const N${i} = ${i}\n`),
    (i: number) => `if len(x) == N${i * 3} {return}\n`,
  ],
  [
    'helpers that ask each other',
    'a.go',
    HELPERS,
    (i: number) => `if f${i}(x) {return}\n`,
  ],
])('stays fast on hundreds of limits: %s', (_, file, before, part) => {
  const text = `${before}func ask(x string) {\n${many(400, part)}q(x)\n}\n`;
  const read = () => {
    const kinds = stopsBefore(file, text).map((s) => s.kind);
    expect(kinds).toContain('ends 3 3 0 Infinity');
  };
  expect(timeOf(read)).toBeLessThan(4_000);
});
it('stays fast on thousands of clauses', () => {
  const clause = (name: string) => (i: number) =>
    `  def ${name}(x) when byte_size(x) == ${i * 3}, do: raise "a"\n`;
  const text = `defmodule A do\n${many(1_000, clause('f'))}${many(1_000, clause('ask'))}  def ask(x) do\n${'    f(x)\n'.repeat(400)}    q(x)\n  end\nend\n`;
  const read = () =>
    expect(stopsBefore('a.ex', text).length).toBeGreaterThan(9);
  expect(timeOf(read)).toBeLessThan(6_000);
});
it('stays fast on choices with thousands of arms', () => {
  const read = (file: string, text: string) => () =>
    expect(stopsBefore(file, text).length).toBeGreaterThan(0);
  const arm = (i: number) => `${i * 2} -> return x\n`;
  const choice = `when (x.length) {\n${many(1_000, arm)}}\n`;
  const kotlin = `fun ask(x: String, n: Int = 9) {\nif (x.length < n) return\n${choice}q(x)\n}\n`;
  expect(timeOf(read('a.kt', kotlin))).toBeLessThan(4_000);
  const either = many(
    300,
    (i) => `} else if (x.length() == ${i * 2}) {\nreturn;\n`
  );
  const java = `class A {\nvoid ask(String x) {\nif (y) {\nreturn;\n${either}}\nq(x);\n}\n}\n`;
  expect(timeOf(read('A.java', java))).toBeLessThan(4_000);
});
it('stays fast on a statement with thousands of parts', () => {
  for (const part of ['&&', '|| ', 'and ', 'x && ', '(', '..', ', '])
    for (const [before, after] of [
      ['', ''],
      ['if (', ') { return }'],
      ['when (x.length) { ', ' -> return }'],
    ]) {
      const own = part.repeat(18_000 / part.length);
      const text = `fun ask(x: String) {\n${before}${own}${after}\nq(x)\n}\n`;
      expect(timeOf(() => stopsBefore('a.kt', text))).toBeLessThan(2_000);
    }
});
it.each([
  ['t.go', (i: number) => `ask("${'a '.repeat(i % 60)}")\n`],
  ['t.go', (i: number) => `x := "${'a '.repeat(i % 60)}"\nask(x)\n`],
  ['t.go', (i: number) => `x: "${'a '.repeat(i % 60)}"\nask(x.x)\n`],
  ['t.rb', (i: number) => `let(:x) { "${'a'.repeat(i % 60)}" }\nask(x)\n`],
  ['t.rb', (i: number) => `["a", "${i}"].each do |x|\n  ask(x)\nend\n`],
  ['t.kt', (i: number) => `listOf("a", "${i}").forEach { ask(it) }\n`],
  [
    'T.java',
    (i: number) => `@CsvSource({"${i}"})\nvoid a(String x) { ask(x); }\n`,
  ],
])(
  'stays fast on a test with thousands of texts of all sizes: %s, %s',
  (file, part) => {
    const text = many(9_000, part);
    const code = codeFor(file, text);
    const stop = { index: 0, name: 'x', names: ['x'] };
    const stops = Array.from({ length: 50 }, (_, i) => ({
      ...stop,
      kind: `ends ${i * 5} ${i * 5 + 2} 0 ${Infinity}` as const,
    }));
    const all = [...text.matchAll(/ask/g)].slice(0, 2_000);
    const ask = ({ index: at }: { index: number }) =>
      getsNothing({ code, at, name: 'ask', stops });
    expect(timeOf(() => all.filter(ask))).toBeLessThan(4_000);
  }
);
it('stays fast on functions with limits that ask each other in a circle', () => {
  const { file, code, project } = CASES.Go;
  const names = Array.from({ length: 50 }, (_, i) => `q${i}`);
  const wide = many(27, (i) => {
    const checks = many(
      10,
      (n) =>
        `if len(q${(n * 7 + i) % 50}) == ${(i + 1) * (n + 1) * 5} { return }\n`
    );
    const next = `f${(i + 1) % 27}(${names.join(', ')})`;
    const other = `f${(i * 7 + 3) % 27}(${[...names].reverse().join(', ')})`;
    return `func f${i}(${names.join(', ')} string) {\n${checks}${next}\n${other}\nask.Ask(c, q3)\n}\n`;
  });
  const files = {
    ...project,
    [file]: code,
    'web/h.go': `package web\nimport "example.com/x/ask"\n${wide}`,
    'web/h_test.go': `package web\nfunc TestF(t *testing.T) { f0(${names.map(() => '"abc"').join(', ')}) }\n`,
  };
  const judge = () =>
    expect(verdictsOf({ files, file })['CL-TEST']).toBe(
      'present web/h_test.go'
    );
  expect(timeOf(judge)).toBeLessThan(10_000);
});
