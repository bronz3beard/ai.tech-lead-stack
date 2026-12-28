import type { KitRows } from './rows';

const CALL = `response, err := client.Responses.New(context.Background(), responses.ResponseNewParams{
		Model: "qwen3:8b",
		Input: responses.ResponseNewParamsInputUnion{OfString: openai.String(prompt)},
	})
	if err != nil {
		return "", fmt.Errorf("the call failed: %w", err)
	}
	text := response.OutputText()
`;

export const go: KitRows = {
  language: 'go',
  file: 'ask/ask.go',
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
        'evals/ask/main.go',
        '// "example.com/shop/ask"',
        '"example.com/shop/ask"',
      ],
      ['evals/ask/main.go', '// return ask.Ask(', 'return ask.Ask('],
      ['evals/ask/main.go', '\tpanic("Not written yet")\n', ''],
    ],
    'CL-TYPE': [
      ['ask/ask.go', 'ReplaceWithYourFields string', 'Status string'],
      ['ask/ask.go', 'json:"replaceWithYourFields"', 'json:"status"'],
      ['ask/ask.go', '// var answer Answer', 'var answer Answer'],
      ['ask/ask.go', '// if err := json.', 'if err := json.'],
      ['ask/ask.go', '// \treturn "", fmt', '\treturn "", fmt'],
      ['ask/ask.go', '// }', '}'],
      ['ask/ask.go', '// if answer.Replace', 'if answer.Replace'],
      ['ask/ask.go', 'answer.ReplaceWithYourFields', 'answer.Status'],
      ['ask/ask.go', '// \treturn "", fmt', '\treturn "", fmt'],
      ['ask/ask.go', '// }', '}'],
      [
        'ask/ask.go',
        `	var data map[string]string
	if err := json.Unmarshal([]byte(text), &data); err != nil {
		return "", err
	}
`,
        '',
      ],
      ['ask/ask.go', 'data["status"]', 'answer.Status'],
    ],
    'LR7-context-budget': [],
    'LR7-retry': [
      ['ask/ask.go', `	${CALL}	// AFTER`, '	// AFTER'],
      [
        'ask/ask.go',
        `		panic("Not written yet")
`,
        `		${CALL.replaceAll('\n\t', '\n\t\t')}		if json.Unmarshal([]byte(text), &data) == nil {
			break
		}
		if attempt == 2 {
			return "", fmt.Errorf("the answer does not fit: %s", text)
		}
`,
      ],
      [
        'ask/ask.go',
        `	var data map[string]string
	if err := json.Unmarshal([]byte(text), &data); err != nil {
		return "", err
	}
	return text, os`,
        '	return data["status"], os',
      ],
      ['ask/ask.go', '	for attempt', '	var data map[string]string\n	for attempt'],
    ],
  },
  names: [
    {
      file: 'ask/ask.go',
      code: 'package ask\n',
      project: { 'go.mod': 'module example.com/shop\n' },
      test: 'ask/ask_test.go',
      eval: 'evals/ask/main.go',
      holds: [
        'package ask\n',
        'func TestAsk(',
        '- run: go test ./...',
        '// Run it with: go run ./evals/ask\n',
        '\t// "example.com/shop/ask"\n',
        '"evals/ask.json"',
      ],
    },
    {
      file: 'services/api/my-ask/ask_all.go',
      code: '// Package ask asks.\npackage ask\n',
      project: { 'services/api/go.mod': 'module example.com/shop\n' },
      test: 'services/api/my-ask/ask_all_test.go',
      eval: 'services/api/evals/ask_all/main.go',
      holds: [
        'package ask\n',
        'func TestAskAll(',
        '- run: go test ./...\n        working-directory: services/api',
        '// Run it in services/api with: go run ./evals/ask_all\n',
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
      eval: 'cmd/shop/evals/ask/main.go',
      holds: [
        '// Run it with: go run ./cmd/shop/evals/ask\n',
        '\t// "example.com/shop/cmd/shop/internal/ask"\n',
      ],
    },
    {
      file: 'internal/ask/ask.go',
      code: 'package ask\n',
      project: { 'go.mod': 'module example.com/shop\n' },
      test: 'internal/ask/ask_test.go',
      eval: 'evals/ask/main.go',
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
