import { indented, type KitRows, uncomment } from './rows';

const FILE = 'lib/ask.rb';
const CALL = `response = CLIENT.responses.create(model: "qwen3:8b", input: prompt)
  text = response.output_text
`;

const SHAPE =
  '  fields = { "replaceWithYourFields" => String } # the class of each: String, Numeric, Array, Hash\n';
const CHECK = [
  'answer = JSON.parse(text)',
  'unless answer.is_a?(Hash) && fields.all? { |name, type| type === answer[name] }',
  '  raise JSON::ParserError, "The answer does not fit: #{text}"',
  'end',
];
const ABOVE = '  # Put "fields" above these lines.\n';

export const ruby: KitRows = {
  language: 'ruby',
  file: FILE,
  code: `require "json"
require "openai"

CLIENT = OpenAI::Client.new(base_url: "http://localhost:11434/v1", api_key: "ollama")

# BESIDE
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
      [
        'spec/lib_ask_e2addae0_spec.rb',
        '# require_relative "../',
        'require_relative "../',
      ],
      [
        'spec/lib_ask_e2addae0_spec.rb',
        'raise NotImplementedError, "Not written yet"',
        `answer = Struct.new(:output_text).new('{"status":"ok"}')
    allow(CLIENT).to receive_message_chain(:responses, :create).and_return(answer)
    expect(ask("a question")).to eq('{"status":"ok"}')`,
      ],
    ],
    'CL-EVAL': [
      [
        'evals/lib_ask_e2addae0_eval.rb',
        '# require_relative "../',
        'require_relative "../',
      ],
      [
        'evals/lib_ask_e2addae0_eval.rb',
        'raise NotImplementedError, "Not written yet"',
        'ask(question)',
      ],
    ],
    'CL-TYPE': [
      ...uncomment(FILE, CHECK),
      [FILE, '  data = JSON.parse(text)\n', ''],
      [FILE, 'data["status"]', 'answer["replaceWithYourFields"]'],
    ],
    'LR7-context-budget': [
      [FILE, 'input: prompt', 'input: fit_to_context(prompt, 3000)'],
    ],
    'LR7-retry': [
      [FILE, `  ${CALL}`, ''],
      [FILE, SHAPE, ''],
      [FILE, indented('  ', CHECK), ''],
      [FILE, ABOVE, `${SHAPE}${ABOVE}`],
      [FILE, '    raise NotImplementedError, "Not written yet"\n', ''],
      [
        FILE,
        '# text = the answer of your own call\n',
        CALL.replace('\n  ', '\n    '),
      ],
      [
        FILE,
        '    # answer = JSON.parse(text), then the check of its fields\n',
        indented('    ', CHECK),
      ],
    ],
  },
  packages: ['rspec'],
  names: [
    {
      file: 'lib/ask.rb',
      test: 'spec/lib_ask_e2addae0_spec.rb',
      eval: 'evals/lib_ask_e2addae0_eval.rb',
      holds: [
        '# require_relative "../lib/ask"\n',
        'RSpec.describe "ask"',
        '- run: bundle exec rspec',
        '# Run it with: bundle exec ruby evals/lib_ask_e2addae0_eval.rb\n',
        'JSON.load_file("evals/lib--ask-e2addae0.json")',
      ],
    },
    {
      file: 'services/api/lib/shop/my-ask.rb',
      project: { 'services/api/Gemfile': 'source "https://rubygems.org"\n' },
      test: 'services/api/spec/lib_shop_my_ask_c06fe58c_spec.rb',
      eval: 'services/api/evals/lib_shop_my_ask_c06fe58c_eval.rb',
      holds: [
        '# require_relative "../lib/shop/my-ask"\n',
        'RSpec.describe "my-ask"',
        'bundle exec rspec\n        working-directory: "services/api"',
        'Run it in services/api with: bundle exec ruby evals/lib_shop_my_ask_c06fe58c_eval.rb',
        'JSON.load_file("evals/lib--shop--my-ask-c06fe58c.json")',
      ],
    },
  ],
};
