import { flow, said } from './fixtures/flow-samples';

/** One function that asks a model and reads the answer, with a mark on it or a
 * line of its class above it. */
const CODE: Record<string, (mark: string) => string> = {
  py: (mark) => `import json
from openai import OpenAI
client = OpenAI()
${mark}
def ask(q):
    res = client.responses.create(model="m", input=q)
    return json.loads(res.output_text)["status"]
`,
  java: (mark) => `import com.openai.client.OpenAIClient;
class Asker {
    ${mark}
    public String ask(String q) {
        var res = client.responses().create(ResponseCreateParams.builder().model("m").input(q).build());
        return mapper.readTree(res.outputText()).path("status").asText();
    }
}
`,
  cs: (mark) => `using OpenAI.Chat;
class Asker
{
    ${mark}
    public string Ask(ChatClient client, string q)
    {
        var res = client.CompleteChat(q);
        return JsonNode.Parse(res.Value.Content[0].Text)?["status"]?.ToString() ?? "";
    }
}
`,
  php: (mark) => `<?php
use OpenAI\\Client;
class Asker {
    ${mark}
    public function ask(Client $client, string $q): string {
        $res = $client->responses()->create(['model' => 'm', 'input' => $q]);
        return json_decode($res->outputText, true)['status'] ?? '';
    }
}
`,
  rb: (mark) => `require "openai"
class Asker
  class Failed < StandardError; end
  ${mark}
  def ask(q)
    res = CLIENT.responses.create(model: "m", input: q)
    JSON.parse(res.output_text)["status"]
  end
end
`,
  rs: (mark) => `use async_openai::Client;
${mark}
async fn ask(client: Client, q: String) -> Result<String, Error> {
    let res = client.responses().create(CreateResponse { input: q, model: "m" }).await?;
    let data: serde_json::Value = serde_json::from_str(&res.output_text())?;
    Ok(data["status"].to_string())
}
`,
  kt: (mark) => `import com.openai.client.OpenAIClient
class Asker(private val client: OpenAIClient) {
    ${mark}
    fun ask(q: String): String {
        val res = client.responses().create(ResponseCreateParams.builder().model("m").input(q).build())
        return mapper.readTree(res.outputText()).path("status").asText()
    }
}
`,
  swift: (mark) => `import OpenAI
struct Asker {
    ${mark}
    func ask(q: String) async throws -> String {
        let query = ChatQuery(messages: [.user(.init(content: .string(q)))], model: .gpt4_o)
        let res = try await openAI.chats(query: query)
        let text = res.choices.first?.message.content ?? ""
        let data = try JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any]
        return data?["status"] as? String ?? ""
    }
}
`,
  ex: (mark) => `defmodule Asker do
  ${mark}
  def ask(q) do
    res = OpenAI.chat_completion(model: "m", messages: [%{role: "user", content: q}])
    Jason.decode!(res.text)["status"]
  end
end
`,
};
const states = (ext: string, text: string, want: string) =>
  said({ file: `app/ask.${ext}`, text, want });

describe('a mark on the function, or a line of its class', () => {
  it.each([
    ['py', ''],
    ['py', '@app.post("/ask")'],
    ['py', '@log_calls'],
    ['java', ''],
    ['java', '@Transactional @PostMapping("/ask")'],
    ['cs', '[HttpPost("ask")]'],
    ['php', ''],
    ['rs', '#[tokio::main]'],
    ['kt', '@PostMapping("/ask")'],
    ['swift', '@MainActor'],
    ['rb', 'attr_reader :client'],
    ['ex', '@doc "Asks."'],
    ['ex', 'require Logger'],
  ])('%s: "%s" changes nothing', (ext, mark) => {
    const want = 'limit=absent retry=absent';
    expect(states(ext, CODE[ext](mark), want)).toBe(want);
  });
  it.each([
    ['py', '@guarded'],
    ['py', '@app.post("/ask")\n@guards.checked(4000)'],
    ['java', '@Guarded'],
    ['java', '@PostMapping("/ask") @Guarded'],
    ['cs', '[Guarded]'],
    ['cs', '[HttpPost("ask"), Guarded(4000)]'],
    ['php', '#[Guarded]'],
    ['rs', '#[guarded]'],
    ['kt', '@Guarded'],
    ['swift', '@Guarded'],
    ['rb', 'before_action :check'],
    ['rb', 'prepend Checked'],
    ['ex', 'plug :check'],
  ])('%s: "%s" may be the limit or the second try', (ext, mark) => {
    const want = 'limit=unknown retry=unknown';
    expect(states(ext, CODE[ext](mark), want)).toBe(want);
  });
  it.each([
    ['py', '@limit_tokens(3000)', 'limit=unknown retry=absent'],
    ['py', '@with_retry(3)', 'limit=absent retry=unknown'],
    ['rb', 'before_action :limit_size', 'limit=unknown retry=absent'],
    ['rb', 'retry_on JSON::ParserError', 'limit=absent retry=unknown'],
  ])('%s: "%s" is about one of them', (ext, mark, want) => {
    expect(states(ext, CODE[ext](mark), want)).toBe(want);
  });
  it('may check what the function gives back', () => {
    const type = (mark: string) => {
      const text = CODE.py(mark).replace('["status"]', '');
      const caller = 'def page(q):\n    print(ask(q)["status"])\n';
      const callers = [{ file: 'app/web.py', text: caller }];
      return flow({ file: 'app/ask.py', text }, { callers })['CL-TYPE'];
    };
    expect(type('')?.state).toBe('absent');
    expect(type('@guarded')).toEqual({
      state: 'unknown',
      evidence: 'app/ask.py:4',
    });
  });
  it('may stand on the class', () => {
    const text = CODE.java('').replace('class', '@Guarded\nclass');
    const want = 'limit=unknown retry=unknown';
    expect(states('java', text, want)).toBe(want);
  });
  it('may stand on a function that calls it', () => {
    const sample = { file: 'app/ask.py', text: CODE.py('') };
    const caller = (mark: string) => ({
      file: 'app/web.py',
      text: `from app.ask import ask\n${mark}\ndef page(q):\n    return ask(q)\n`,
    });
    const limit = (mark: string) =>
      flow(sample, { callers: [caller(mark)] })['LR7-context-budget'];
    expect(limit('@app.post("/ask")')?.state).toBe('absent');
    expect(limit('@guarded')).toEqual({
      state: 'unknown',
      evidence: 'app/web.py:4',
    });
  });
});

describe('a function whose callers are not found by its name', () => {
  it('has a name with letters outside a to z', () => {
    const text = CODE.py('').replace('ask(', 'prüfe(');
    const want = 'limit=unknown retry=unknown';
    expect(states('py', text, want)).toBe(want);
  });
  it('is called through its type', () => {
    const text = `import json
import dspy
from openai import OpenAI
class Asker(dspy.Module):
    def forward(self, q):
        res = client.responses.create(model="m", input=q)
        return json.loads(res.output_text)["status"]
`;
    const sample = { file: 'app/ask.py', text };
    const budget = (caller: string) =>
      flow(sample, { callers: [{ file: 'app/web.py', text: caller }] })[
        'LR7-context-budget'
      ];
    expect(budget('def page():\n    return 1\n')?.state).toBe('absent');
    expect(budget('def page(q):\n    return Asker()(q)\n')).toEqual({
      state: 'unknown',
      evidence: 'app/web.py:2',
    });
  });
  it('is not used by what its own type says of itself', () => {
    const text = CODE.java('private final Log log = Logs.of(Asker.class);');
    const want = 'limit=absent';
    expect(states('java', text, want)).toBe(want);
  });
});

it('takes `guard(q)` for a function where it is one', () => {
  const text = CODE.py('').replace('    res', '    guard(q)\n    res');
  expect(states('py', text, 'limit=unknown')).toBe('limit=unknown');
});
