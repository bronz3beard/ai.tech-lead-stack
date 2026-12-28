import path from 'node:path';

import { lex } from '../lex';
import { NOT_WRITTEN } from '../not-written';
import {
  type Kit,
  type KitPlace,
  nameInPackage,
  packageOf,
  runWith,
  TOO_FEW,
} from './kit';

/** The name in the `package` line, which need not be that of the folder. */
const packageLine = ({ unit }: KitPlace) =>
  /^package[ \t]+(\w+)/m.exec(unit?.lexed.code ?? '')?.[1];

/** The program that runs the cases, with the package imported as `called`. */
const program = ({
  run,
  imported,
  called,
  cases,
}: Record<'run' | 'imported' | 'called' | 'cases', string>) => `// ${run}
package main

import (
	"encoding/json"
	"fmt"
	"os"
	"strings"
	// 1. Import the package of the function that makes the model call:
	// ${imported}
)

func answer(question string) (string, error) {
	// 2. Call it here with what it needs, in place of the line that stops:
	// return ${called}.Ask(question)
	panic("${NOT_WRITTEN}")
}

func main() {
	// 3. Write your own cases in this file:
	data, err := os.ReadFile("${cases}")
	if err != nil {
		panic(err)
	}
	var cases []struct {
		ID, Input     string
		Must, MustNot []string
	}
	if err := json.Unmarshal(data, &cases); err != nil {
		panic(err)
	}
	enough := len(cases) >= 3
	for _, c := range cases {
		enough = enough && len(c.Must) > 0
	}
	if !enough {
		fmt.Println("${TOO_FEW}")
		os.Exit(1)
	}
	failed := 0
	for _, c := range cases {
		text, err := answer(c.Input)
		if err != nil {
			fmt.Println(err)
		}
		ok := err == nil
		for _, word := range c.Must {
			ok = ok && strings.Contains(strings.ToLower(text), strings.ToLower(word))
		}
		for _, word := range c.MustNot {
			ok = ok && !strings.Contains(strings.ToLower(text), strings.ToLower(word))
		}
		if ok {
			fmt.Println("PASS", c.ID)
		} else {
			fmt.Println("FAIL", c.ID)
			failed++
		}
	}
	if failed > 0 {
		os.Exit(1)
	}
}
`;

export const go: Kit = {
  project: /^go\.mod$/,
  shape: {
    needs: 'import "encoding/json" and "fmt"',
    fields: `type Answer struct {
	ReplaceWithYourFields string \`json:"replaceWithYourFields"\`
}`,
    // Go fills in what it finds and says nothing about a missing field.
    check: `var answer Answer
if err := json.Unmarshal([]byte(text), &answer); err != nil {
	return "", fmt.Errorf("the answer does not fit: %w", err)
}
if answer.ReplaceWithYourFields == "" { // the same for every field you use
	return "", fmt.Errorf("a field is missing in the answer: %s", text)
}`,
  },
  // Go returns its errors, so this stands before the call and not in it.
  limit: {
    code: `// Needs: import "fmt"
// fitToContext stops when a text is too long: a local model cuts it without saying so.
func fitToContext(text string, maxTokens int) error {
	if len(text) > maxTokens*4 {
		return fmt.Errorf("the input has %d bytes; %d tokens are about %d", len(text), maxTokens, maxTokens*4)
	}
	return nil
}
`,
    use: `if err := fitToContext(prompt, 3000); err != nil {
	return "", err
}`,
  },
  retry: `// Put the type Answer above the loop, and this line for the code below it:
// var answer Answer
for attempt := 1; attempt <= 2; attempt++ {
	panic("${NOT_WRITTEN}")
	// text, err := the answer of your own call
	// if err != nil {
	// 	return "", err
	// }
	// answer = Answer{} // empty again: a first try can have filled a part of it
	// if json.Unmarshal([]byte(text), &answer) == nil && answer.ReplaceWithYourFields != "" {
	// 	break
	// }
	// if attempt == 2 {
	// 	return "", fmt.Errorf("the answer does not fit: %s", text)
	// }
}`,
  test: (place) => {
    const { file } = place;
    const own = packageLine(place);
    return own
      ? [
          {
            path: file.replace(/\.go$/, '_test.go'),
            code: `package ${own}

import "testing"

func Test${nameInPackage(place).replace(/\p{M}/gu, '')}(t *testing.T) {
	// 1. Call the function to test with a model that always gives the same answer:
	// text, err := Ask("a question")
	// 2. Check the result here, in place of this line:
	t.Fatal("${NOT_WRITTEN}")
}
`,
          },
        ]
      : `Put the test in ${path.posix.basename(file, '.go')}_test.go, in the same folder and the same package.`;
  },
  ci: () => ({
    setup: 'actions/setup-go@v6\nwith: { go-version: stable }',
    steps: ['go test ./...'],
  }),
  eval: (place) => {
    const own = packageLine(place);
    const from = packageOf(place);
    if (own === 'main')
      return `No other program can import "package main". First move the function that makes this call,
with its client and its test, to a package of its own, and scan again: the report then has
the program. Or write it by hand after the move:`;
    if (!own || !from)
      return 'There is no code here, because the go.mod with the name of this module was not found.';
    // Only code beside an `internal` folder can import what is in it.
    const [, beside = ''] = /^(?:(.*)\/)?internal\//.exec(place.file) ?? [];
    // An import path has no other letters and no dash in front, and one bad
    // folder stops `./...`, which leaves out a folder with a dot in front.
    const ownName = place.evalName
      .replace(/[^\w.-]/g, '')
      .replace(/^[.-]+/, '');
    const folder = path.posix.join(beside, 'evals', ownName);
    const texts = {
      run: runWith(place, `go run ./${folder}`),
      cases: place.cases,
      imported: `"${from}"`,
      called: own,
    };
    const plain = program(texts);
    // `answer.Ask` would mean the function `answer` of the program itself.
    const { code } = lex({ file: 'main.go', text: plain });
    const isTaken = new RegExp(`\\b${own}\\b`).test(code);
    const called = isTaken ? `${own}pkg` : own;
    const isPlainImport = !isTaken && path.posix.basename(from) === own;
    const imported = `${isPlainImport ? '' : `${called} `}${texts.imported}`;
    return [
      {
        path: `${folder}/main.go`,
        code: program({ ...texts, called, imported }),
      },
    ];
  },
};
