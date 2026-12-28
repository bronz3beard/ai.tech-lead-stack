import { type KitRows, uncomment } from './rows';

const FILE = 'src/ai/ask.rs';
const CALL = `let request = CreateResponseArgs::default().model("qwen3:8b").input(prompt).build()?;
    let response = client.responses().create(request).await?;
    let text = response.output_text().unwrap_or_default();
`;
const READ = `let data: serde_json::Value = serde_json::from_str(&text)?;
`;
const STATUS = 'data["status"].as_str().unwrap_or_default()';

const CHECK = 'let answer: Answer = serde_json::from_str(&text)?;';

export const rust: KitRows = {
  language: 'rust',
  file: FILE,
  code: `use async_openai::{Client, config::OpenAIConfig, types::responses::CreateResponseArgs};

// BESIDE
pub async fn ask(prompt: &str) -> Result<String, Box<dyn std::error::Error>> {
    let config = OpenAIConfig::new().with_api_base("http://localhost:11434/v1").with_api_key("ollama");
    let client = Client::with_config(config);
    // BEFORE
    ${CALL}    // AFTER
    ${READ}    std::fs::write("answer.txt", ${STATUS})?;
    Ok(text)
}
`,
  project: {
    'Cargo.toml': '[package]\nname = "my-crate"\n',
    'src/lib.rs': 'pub mod ai;\n',
  },
  written: {
    'CL-GATE': [
      ['tests/src_ai_ask_190ac689.rs', '// use my_crate', 'use my_crate'],
      [
        'tests/src_ai_ask_190ac689.rs',
        'panic!("Not written yet");',
        `let runtime = tokio::runtime::Runtime::new().unwrap();
    let text = runtime.block_on(ask("a question")).unwrap();
    assert_eq!(text, r#"{"status": "ok"}"#);`,
      ],
    ],
    'CL-EVAL': [
      [
        'examples/src_ai_ask_190ac689_eval.rs',
        '// use my_crate',
        'use my_crate',
      ],
      [
        'examples/src_ai_ask_190ac689_eval.rs',
        'panic!("Not written yet");',
        'tokio::runtime::Runtime::new()?.block_on(ask(question))',
      ],
    ],
    'CL-TYPE': [
      ...uncomment(FILE, [CHECK]),
      [FILE, `    ${READ}`, ''],
      [FILE, STATUS, '&answer.replace_with_your_fields'],
    ],
    'LR7-context-budget': [
      [FILE, '.input(prompt)', '.input(fit_to_context(prompt, 3000)?)'],
    ],
    'LR7-retry': [
      [FILE, `    ${CALL}`, ''],
      [FILE, `    ${CHECK}\n`, ''],
      [FILE, '        panic!("Not written yet");\n', ''],
      [
        FILE,
        '// let text = the answer of your own call;\n',
        CALL.replaceAll('\n    ', '\n        '),
      ],
      ...uncomment(FILE, [
        'match serde_json::from_str::<Answer>(&text) {',
        '    Ok(answer) => break answer,',
        '    Err(error) if attempt == 2 => return Err(error.into()),',
        '    Err(_) => {} // it does not fit: once more',
        '}',
      ]),
      [FILE, 'Ok(text)', 'Ok(answer.replace_with_your_fields)'],
    ],
  },
  packages: ['serde', 'serde_json'],
  names: [
    {
      file: 'src/ai/ask.rs',
      code: 'pub(crate) fn model() {}\npub async fn ask() {}\n',
      project: {
        'Cargo.toml': '[package]\nname = "my-crate"\n',
        'src/lib.rs': 'pub mod ai;\n',
      },
      test: 'tests/src_ai_ask_190ac689.rs',
      eval: 'examples/src_ai_ask_190ac689_eval.rs',
      holds: [
        '// use my_crate::ai::ask::ask;\n',
        '- run: cargo test',
        '// Run it with: cargo run --example src_ai_ask_190ac689_eval\n',
        'read_to_string("evals/src--ai--ask-190ac689.json")',
      ],
    },
    {
      file: 'crates/api/src/ai/mod.rs',
      code: 'pub struct Asker;\n',
      project: {
        'Cargo.toml': '[workspace]\nmembers = ["crates/api"]\n',
        'crates/api/Cargo.toml': '[package]\nname = "api"\n',
        'crates/api/src/lib.rs': 'pub mod ai;\n',
      },
      test: 'crates/api/tests/src_ai_mod_c92933ff.rs',
      eval: 'crates/api/examples/src_ai_mod_c92933ff_eval.rs',
      holds: [
        '// use api::ai::Asker;\n',
        'cargo test\n        working-directory: "crates/api"',
        '// Run it in crates/api with: cargo run --example src_ai_mod_c92933ff_eval\n',
        'read_to_string("evals/src--ai--mod-c92933ff.json")',
      ],
    },
    {
      // `lib` says nothing: the name of the crate's folder does.
      file: 'crates/ask/src/lib.rs',
      code: 'pub fn ask() {}\n',
      project: { 'crates/ask/Cargo.toml': '[package]\nname = "ask"\n' },
      test: 'crates/ask/tests/src_lib_b1a35a68.rs',
      eval: 'crates/ask/examples/src_lib_b1a35a68_eval.rs',
      holds: ['// use ask::ask;\n'],
    },
    {
      file: 'src/lib.rs',
      code: 'pub fn ask() {}\n',
      project: { 'Cargo.toml': '[package]\nname = "my-crate"\n' },
      test: 'tests/src_lib_b1a35a68.rs',
      eval: 'examples/src_lib_b1a35a68_eval.rs',
      holds: ['// use my_crate::ask;\n'],
    },
    {
      file: 'src/main.rs',
      code: 'fn main() {}\n',
      project: { 'Cargo.toml': '[package]\nname = "my-crate"\n' },
      test: 'src/main.rs:1',
      eval: 'src/main.rs:1',
      holds: ['src/lib.rs', 'same answer', 'prints PASS or FAIL'],
    },
    {
      // Only the program has this module: there is no library to use.
      file: 'src/ask.rs',
      code: 'pub fn ask() {}\n',
      project: {
        'Cargo.toml': '[package]\nname = "my-crate"\n',
        'src/main.rs': 'mod ask;\nfn main() {}\n',
        'crates/other/src/lib.rs': '',
      },
      test: 'src/ask.rs:1',
      eval: 'src/ask.rs:1',
      holds: ['src/lib.rs', 'same answer', 'prints PASS or FAIL'],
    },
    {
      // Its library has a file of its own.
      file: 'src/ask.rs',
      code: 'pub fn ask() {}\n',
      project: {
        'Cargo.toml':
          '[package]\nname = "my-crate"\n\n[lib]\npath = "src/shop.rs"\n',
      },
      test: 'tests/src_ask_f9ad5c3a.rs',
      eval: 'examples/src_ask_f9ad5c3a_eval.rs',
      holds: ['// use my_crate::ask::ask;\n'],
    },
    {
      file: 'src/ask.rs',
      code: 'pub fn ask() {}\n',
      test: 'src/ask.rs:1',
      eval: 'src/ask.rs:1',
      holds: ['Cargo.toml', 'same answer', 'prints PASS or FAIL'],
    },
  ],
};
