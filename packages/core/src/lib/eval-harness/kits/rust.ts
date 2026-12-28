import { NOT_WRITTEN } from '../not-written';
import {
  type Files,
  type Kit,
  type KitPlace,
  packageOf,
  runWith,
  snake,
  TOO_FEW,
} from './kit';

const FIRST_NAME =
  /^pub[ \t]+(?:(?:async|const|unsafe)[ \t]+)*(?:fn|struct)[ \t]+(\w+)/m;

/** The line that names the project's code, as a comment. */
function useOf(place: KitPlace) {
  const [, name] = FIRST_NAME.exec(place.unit?.lexed.code ?? '') ?? [];
  const module = packageOf(place).replaceAll('.', '::');
  return `// use ${name ? `${module}::${name}` : module};`;
}

const hasLibrary = ({ sources }: KitPlace) =>
  sources.some(
    ({ file, text }) =>
      file === 'src/lib.rs' || (file === 'Cargo.toml' && /^\[lib\]/m.test(text))
  );

/** A test and an example are programs of their own: they see only a library. */
const ifLibrary = (place: KitPlace, files: () => Files) =>
  packageOf(place) && place.file !== 'src/main.rs' && hasLibrary(place)
    ? files()
    : `A test and an eval can use only the library of a crate. This code is in a program,
or the src/lib.rs or the Cargo.toml of its crate was not found. First move the function
that makes this call to src/lib.rs, or to a module that is "pub" there, and scan again:
the report then has the code. Or write it by hand after the move:`;

const serde = (add: string) =>
  `serde (tried with 1.0) and serde_json (tried with 1.0):
${add} serde_json serde --features serde/derive`;

export const rust: Kit = {
  project: /^Cargo\.toml$/,
  reads: /(?:^|\/)src\/lib\.rs$/,
  shape: {
    needs: serde('cargo add'),
    fields: `#[derive(serde::Deserialize)]
struct Answer {
    replace_with_your_fields: String,
}`,
    check: 'let answer: Answer = serde_json::from_str(&text)?;',
  },
  // An `io::Error`, because `?` turns it into the error of `anyhow`, but not a text.
  limit: {
    code: `/// Stops when a text is too long: a local model cuts it without saying so.
fn fit_to_context(text: &str, max_tokens: usize) -> std::io::Result<&str> {
    if text.len() > max_tokens * 4 {
        return Err(std::io::Error::other(format!(
            "The input has {} bytes; {max_tokens} tokens are about {}.",
            text.len(),
            max_tokens * 4
        )));
    }
    Ok(text)
}
`,
    use: '  fit_to_context(prompt, 3000)? in place of prompt',
  },
  retry: `let mut attempt = 0;
let answer = loop {
    attempt += 1;
    panic!("${NOT_WRITTEN}");
    // let text = the answer of your own call;
    // match serde_json::from_str::<Answer>(&text) {
    //     Ok(answer) => break answer,
    //     Err(error) if attempt == 2 => return Err(error.into()),
    //     Err(_) => {} // it does not fit: once more
    // }
};`,
  test: (place) =>
    ifLibrary(place, () => [
      {
        path: `tests/${snake(place.evalName)}.rs`,
        code: `// 1. Name the function to test. It has to be "pub", in a crate with a src/lib.rs:
${useOf(place)}

#[test]
fn gives_the_right_result() {
    // 2. Call it with a model that always gives the same answer, and check the result.
    // For an async function: tokio::runtime::Runtime::new().unwrap().block_on(...)
    panic!("${NOT_WRITTEN}");
}
`,
      },
    ]),
  ci: () => ({ steps: ['cargo test'] }),
  eval: (place) => {
    const example = `${snake(place.evalName)}_eval`;
    return ifLibrary(place, () => [
      {
        path: `examples/${example}.rs`,
        code: `// ${runWith(place, `cargo run --example ${example}`)}
// Needs ${serde('// cargo add --dev')}

// 1. Name the function that makes the model call. It has to be "pub", in a crate with a src/lib.rs:
${useOf(place)}

type Error = Box<dyn std::error::Error>;

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct Case {
    id: String,
    input: String,
    must: Vec<String>,
    must_not: Vec<String>,
}

fn answer(question: &str) -> Result<String, Error> {
    // 2. Call it here with what it needs, and return its answer as text.
    // For an async function: tokio::runtime::Runtime::new()?.block_on(...)
    panic!("${NOT_WRITTEN}");
}

fn main() -> Result<(), Error> {
    // 3. Write your own cases in this file:
    let cases: Vec<Case> = serde_json::from_str(&std::fs::read_to_string("${place.cases}")?)?;
    if cases.len() < 3 || cases.iter().any(|case| case.must.is_empty()) {
        println!(
            "${TOO_FEW}"
        );
        std::process::exit(1);
    }
    let mut failed = 0;
    for case in &cases {
        let text = answer(&case.input)?.to_lowercase();
        let has = |word: &String| text.contains(&word.to_lowercase());
        let ok = case.must.iter().all(has) && !case.must_not.iter().any(has);
        println!("{} {}", if ok { "PASS" } else { "FAIL" }, case.id);
        failed += i32::from(!ok);
    }
    std::process::exit(failed.min(1));
}
`,
      },
    ]);
  },
};
