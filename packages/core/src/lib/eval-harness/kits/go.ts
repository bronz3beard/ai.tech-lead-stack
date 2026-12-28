import path from 'node:path';

import { type Kit, type KitPlace, NOT_WRITTEN, pascal } from './kit';

/** The name in the `package` line, which need not be that of the folder. */
const packageLine = ({ unit }: KitPlace) =>
  /^package[ \t]+(\w+)/m.exec(unit?.lexed.code ?? '')?.[1];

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
  limit: `// Needs: import "fmt"
const maxTokens = 3000
if len(prompt) > maxTokens*4 {
	return "", fmt.Errorf("the input has %d bytes; %d tokens are about %d", len(prompt), maxTokens, maxTokens*4)
}`,
  retry: `for attempt := 1; attempt <= 2; attempt++ {
	panic("${NOT_WRITTEN}")
	// text, err := the answer of your own call
	// if err != nil {
	// 	return "", err
	// }
	// if json.Unmarshal([]byte(text), &answer) == nil && answer.Status != "" {
	// 	break
	// }
	// if attempt == 2 {
	// 	return "", fmt.Errorf("the answer does not fit: %s", text)
	// }
}`,
  test: (place) => {
    const { file, name } = place;
    const own = packageLine(place);
    return own
      ? [
          {
            path: file.replace(/\.go$/, '_test.go'),
            code: `package ${own}

import "testing"

func Test${pascal(name)}(t *testing.T) {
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
  ci: () => [
    'uses: actions/setup-go@v6\nwith: { go-version: stable }',
    'run: go test ./...',
  ],
  eval: (place) =>
    packageLine(place) === 'main'
      ? 'No other program can import "package main": first move the function that makes this\ncall to a package of its own.'
      : '',
};
