import { NOT_WRITTEN } from '../not-written';
import { type Kit, type KitPlace, runWith, snake, TOO_FEW } from './kit';

/** The line that loads `file` from a folder of the project, as a comment. */
const loadOf = ({ file }: KitPlace) =>
  `# require_relative "../${file.replace(/\.rb$/, '')}"`;

export const ruby: Kit = {
  project: /^(?:Gemfile|gems\.rb|.+\.gemspec)$/,
  shape: {
    needs: 'require "json"',
    fields: `fields = { "replaceWithYourFields" => String } # the class of each: String, Numeric, Array, Hash`,
    check: `answer = JSON.parse(text)
unless answer.is_a?(Hash) && fields.all? { |name, type| type === answer[name] }
  raise JSON::ParserError, "The answer does not fit: #{text}"
end`,
  },
  limit: {
    code: `# Stops when a text is too long: a local model cuts it without saying so.
def fit_to_context(text, max_tokens)
  size = text.to_s.length
  if size > max_tokens * 4
    raise ArgumentError, "The input has #{size} characters; #{max_tokens} tokens are about #{max_tokens * 4}."
  end
  text
end
`,
    use: '  fit_to_context(prompt, 3000) in place of prompt',
  },
  retry: `# Needs: require "json"
# Put "fields" above these lines.
attempt = 0
begin
  attempt += 1
  raise NotImplementedError, "${NOT_WRITTEN}"
  # text = the answer of your own call
  # answer = JSON.parse(text), then the check of its fields
rescue JSON::ParserError # what both raise when the answer does not fit
  retry if attempt < 2
  raise
end`,
  test: (place) => [
    {
      path: `spec/${snake(place.evalName)}_spec.rb`,
      code: `# Needs rspec (tried with 3.13).
# 1. Load the file to test (in Rails: require "rails_helper"):
${loadOf(place)}

RSpec.describe "${place.name}" do
  it "gives the right result" do
    # 2. Call it with a model that always gives the same answer, and check the result.
    raise NotImplementedError, "${NOT_WRITTEN}"
  end
end
`,
    },
  ],
  ci: () => ({
    setup:
      'ruby/setup-ruby@v1\nwith: { ruby-version: ruby } # the newest one, or the version of this project',
    steps: [
      'bundle install # needs rspec in the Gemfile: bundle add rspec',
      'bundle exec rspec',
    ],
  }),
  eval: (place) => {
    const path = `evals/${snake(place.evalName)}_eval.rb`;
    return [
      {
        path,
        code: `# ${runWith(place, `bundle exec ruby ${path}`)}
require "json"

# 1. Load the file with the method that makes the model call:
${loadOf(place)}

def answer(question)
  # 2. Call it here with what it needs, and return its answer as text.
  raise NotImplementedError, "${NOT_WRITTEN}"
end

# 3. Write your own cases in this file:
cases = JSON.load_file("${place.cases}")
if cases.length < 3 || cases.any? { |c| c["must"].empty? }
  abort "${TOO_FEW}"
end

failed = cases.reject do |c|
  text = answer(c["input"]).downcase
  ok = c["must"].all? { |word| text.include?(word.downcase) } &&
       c["mustNot"].none? { |word| text.include?(word.downcase) }
  puts "#{ok ? "PASS" : "FAIL"} #{c["id"]}"
  ok
end
exit 1 if failed.any?
`,
      },
    ];
  },
};
