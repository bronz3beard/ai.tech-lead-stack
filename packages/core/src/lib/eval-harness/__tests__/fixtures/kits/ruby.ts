import type { KitRows } from './rows';

const CALL = `response = CLIENT.responses.create(model: "qwen3:8b", input: prompt)
  text = response.output_text
`;

export const ruby: KitRows = {
  language: 'ruby',
  file: 'lib/ask.rb',
  code: `require "json"
require "openai"

CLIENT = OpenAI::Client.new(base_url: "http://localhost:11434/v1", api_key: "ollama")

def ask(prompt)
  # BEFORE
  ${CALL}  # AFTER
  data = JSON.parse(text)
  File.write("answer.txt", data["status"])
  text
end
`,
  written: {
    'CL-GATE': [
      ['spec/ask_spec.rb', '# require_relative "../', 'require_relative "../'],
      [
        'spec/ask_spec.rb',
        'raise NotImplementedError, "Not written yet"',
        `answer = Struct.new(:output_text).new('{"status":"ok"}')
    allow(CLIENT).to receive_message_chain(:responses, :create).and_return(answer)
    expect(ask("a question")).to eq('{"status":"ok"}')`,
      ],
    ],
    'CL-EVAL': [
      ['evals/ask_eval.rb', '# require_relative "../', 'require_relative "../'],
      [
        'evals/ask_eval.rb',
        'raise NotImplementedError, "Not written yet"',
        'ask(question)',
      ],
    ],
    'CL-TYPE': [
      ['lib/ask.rb', 'replaceWithYourFields', 'status'],
      ['lib/ask.rb', '# answer = JSON', 'answer = JSON'],
      ['lib/ask.rb', '# unless answer', 'unless answer'],
      ['lib/ask.rb', '#   raise JSON', '  raise JSON'],
      ['lib/ask.rb', '# end', 'end'],
      ['lib/ask.rb', '  data = JSON.parse(text)\n', ''],
      ['lib/ask.rb', 'data["status"]', 'answer["status"]'],
    ],
    'LR7-context-budget': [],
    'LR7-retry': [
      ['lib/ask.rb', `  ${CALL}  # AFTER`, '  # AFTER'],
      [
        'lib/ask.rb',
        '    raise NotImplementedError, "Not written yet"\n',
        `    ${CALL.replace('\n  ', '\n    ')}    data = JSON.parse(text)
`,
      ],
      ['lib/ask.rb', '  # AFTER\n  data = JSON.parse(text)\n', '  # AFTER\n'],
    ],
  },
  names: [
    {
      file: 'lib/ask.rb',
      test: 'spec/ask_spec.rb',
      eval: 'evals/ask_eval.rb',
      holds: [
        '# require_relative "../lib/ask"\n',
        'RSpec.describe "ask"',
        '- run: bundle exec rspec',
        '# Run it with: bundle exec ruby evals/ask_eval.rb\n',
        'JSON.load_file("evals/ask.json")',
      ],
    },
    {
      file: 'services/api/lib/shop/my-ask.rb',
      project: { 'services/api/Gemfile': 'source "https://rubygems.org"\n' },
      test: 'services/api/spec/my_ask_spec.rb',
      eval: 'services/api/evals/my_ask_eval.rb',
      holds: [
        '# require_relative "../lib/shop/my-ask"\n',
        'RSpec.describe "my-ask"',
        'bundle exec rspec\n        working-directory: services/api',
        'Run it in services/api with: bundle exec ruby evals/my_ask_eval.rb',
        'JSON.load_file("evals/my-ask.json")',
      ],
    },
  ],
};
