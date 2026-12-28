import { indented, type KitRows, uncomment } from './rows';

const FILE = 'ask/ask.go';
const CALL = `response, err := client.Responses.New(context.Background(), responses.ResponseNewParams{
		Model: "qwen3:8b",
		Input: responses.ResponseNewParamsInputUnion{OfString: openai.String(prompt)},
	})
	if err != nil {
		return "", fmt.Errorf("the call failed: %w", err)
	}
	text := response.OutputText()
`;

const SHAPE = `	type Answer struct {
		ReplaceWithYourFields string \`json:"replaceWithYourFields"\`
	}
`;
const CHECK = [
  'var answer Answer',
  'if err := json.Unmarshal([]byte(text), &answer); err != nil {',
  '\treturn "", fmt.Errorf("the answer does not fit: %w", err)',
  '}',
  'if answer.ReplaceWithYourFields == "" { // the same for every field you use',
  '\treturn "", fmt.Errorf("a field is missing in the answer: %s", text)',
  '}',
];
const ABOVE =
  '\t// Put the type Answer above the loop, and this line for the code below it:\n';

export const go: KitRows = {
  language: 'go',
  file: FILE,
  code: `package ask

import (
	"context"
	"encoding/json"
	"fmt"
	"os"

	"github.com/openai/openai-go/v3"
	"github.com/openai/openai-go/v3/option"
	"github.com/openai/openai-go/v3/responses"
)

var client = openai.NewClient(option.WithBaseURL("http://localhost:11434/v1"))

// BESIDE
func Ask(prompt string) (string, error) {
	// BEFORE
	${CALL}	// AFTER
	var data map[string]string
	if err := json.Unmarshal([]byte(text), &data); err != nil {
		return "", err
	}
	return text, os.WriteFile("answer.txt", []byte(data["status"]), 0o600)
}
`,
  project: { 'go.mod': 'module example.com/shop\n' },
  written: {
    'CL-GATE': [
      ['ask/ask_test.go', '// text, err := Ask(', 'text, err := Ask('],
      [
        'ask/ask_test.go',
        't.Fatal("Not written yet")',
        'if err != nil || text != "{}" {\n\t\tt.Fatal(text, err)\n\t}',
      ],
    ],
    'CL-EVAL': [
      [
        'evals/ask--ask-0ad31c96/main.go',
        '// "example.com/shop/ask"',
        '"example.com/shop/ask"',
      ],
      [
        'evals/ask--ask-0ad31c96/main.go',
        '// return ask.Ask(',
        'return ask.Ask(',
      ],
      ['evals/ask--ask-0ad31c96/main.go', '\tpanic("Not written yet")\n', ''],
    ],
    'CL-TYPE': [
      ...uncomment(FILE, CHECK),
      [
        FILE,
        `	var data map[string]string
	if err := json.Unmarshal([]byte(text), &data); err != nil {
		return "", err
	}
`,
        '',
      ],
      [FILE, 'data["status"]', 'answer.ReplaceWithYourFields'],
    ],
    'LR7-context-budget': uncomment(FILE, [
      'if err := fitToContext(prompt, 3000); err != nil {',
      '\treturn "", err',
      '}',
    ]),
    'LR7-retry': [
      [FILE, `	${CALL}`, ''],
      [FILE, SHAPE, ''],
      [FILE, indented('\t', CHECK), ''],
      [FILE, ABOVE, `${SHAPE}${ABOVE}`],
      ...uncomment(FILE, ['var answer Answer']),
      [FILE, '\t\tpanic("Not written yet")\n', ''],
      [
        FILE,
        '// text, err := the answer of your own call\n',
        CALL.replaceAll('\n\t', '\n\t\t'),
      ],
      ...uncomment(FILE, [
        'if err != nil {',
        '\treturn "", err',
        '}',
        'answer = Answer{} // empty again: a first try can have filled a part of it',
        'if json.Unmarshal([]byte(text), &answer) == nil && answer.ReplaceWithYourFields != "" {',
        '\tbreak',
        '}',
        'if attempt == 2 {',
        '\treturn "", fmt.Errorf("the answer does not fit: %s", text)',
        '}',
      ]),
      [FILE, 'return text, os', 'return answer.ReplaceWithYourFields, os'],
    ],
  },
  packages: [],
  names: [
    {
      file: 'ask/ask.go',
      code: 'package ask\n',
      project: { 'go.mod': 'module example.com/shop\n' },
      test: 'ask/ask_test.go',
      eval: 'evals/ask--ask-0ad31c96/main.go',
      holds: [
        'package ask\n',
        'func TestAsk9a86ce19(',
        '- run: go test ./...',
        '// Run it with: go run ./evals/ask--ask-0ad31c96\n',
        '\t// "example.com/shop/ask"\n',
        '"evals/ask--ask-0ad31c96.json"',
      ],
    },
    {
      file: 'services/api/my-ask/ask_all.go',
      code: '// Package ask asks.\npackage ask\n',
      project: { 'services/api/go.mod': 'module example.com/shop\n' },
      test: 'services/api/my-ask/ask_all_test.go',
      eval: 'services/api/evals/my-ask--ask_all-1b82aeba/main.go',
      holds: [
        'package ask\n',
        'func TestAskAll752fa095(',
        '- run: go test ./...\n        working-directory: "services/api"',
        '// Run it in services/api with: go run ./evals/my-ask--ask_all-1b82aeba\n',
        '\t// ask "example.com/shop/my-ask"\n',
        '\t// return ask.Ask(question)\n',
      ],
    },
    {
      // Only code below `cmd/shop` can import it.
      file: 'cmd/shop/internal/ask/ask.go',
      code: 'package ask\n',
      project: { 'go.mod': 'module example.com/shop\n' },
      test: 'cmd/shop/internal/ask/ask_test.go',
      eval: 'cmd/shop/evals/cmd--shop--internal--ask--ask-952ab47d/main.go',
      holds: [
        '// Run it with: go run ./cmd/shop/evals/cmd--shop--internal--ask--ask-952ab47d\n',
        '\t// "example.com/shop/cmd/shop/internal/ask"\n',
      ],
    },
    {
      file: 'internal/ask/ask.go',
      code: 'package ask\n',
      project: { 'go.mod': 'module example.com/shop\n' },
      test: 'internal/ask/ask_test.go',
      eval: 'evals/internal--ask--ask-ec8f331f/main.go',
      holds: ['\t// "example.com/shop/internal/ask"\n'],
    },
    {
      file: 'ask/ask.go',
      code: 'package ask\n',
      test: 'ask/ask_test.go',
      eval: 'ask/ask.go:1',
      holds: ['go.mod', 'prints PASS or FAIL'],
    },
    {
      file: 'main.go',
      code: 'package main\n',
      project: { 'go.mod': 'module example.com/shop\n' },
      test: 'main_test.go',
      eval: 'main.go:1',
      holds: [
        'package main\n',
        'can import "package main"',
        'prints PASS or FAIL',
      ],
    },
    {
      // Its text is not at hand.
      file: 'ask/ask.go',
      test: 'ask/ask.go:1',
      eval: 'ask/ask.go:1',
      holds: ['same answer', 'prints PASS or FAIL', 'go test ./...'],
    },
  ],
};
