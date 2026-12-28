import { commandsIn, withPrograms } from '../shell-commands';

/** Each command as its words; `?` for one that need not run or fail, `??` for
 * one that only an unknown program names. */
const read = (text: string, stops = true) =>
  withPrograms(commandsIn({ text, stops })).map((c) =>
    [
      c.isGuess ? '??' : c.isSure ? '' : '?',
      c.call ? `<${c.call.name}>${c.args?.join(' ') ?? ''}` : c.words.join(' '),
      c.folder === '.' ? '' : ` in ${c.folder}`,
    ].join('')
  );

describe('commandsIn', () => {
  // prettier-ignore
  it.each<[string, string[]]>([
    ['npm ci && npm test', ['npm ci', '<test>']],
    ['echo "npm test" # npm test', ['echo npm test']],
    ["echo 'a; npm test'\nnpm i jest", ['echo a; npm test', 'npm i jest']],
    ['A="b c" CI=1 timeout 60 npx -y jest a', ['jest a']],
    ['npm test -- --ci "a b"', ['<test>--ci a b']],
    ['yarn jest a', ['<jest>a', 'jest a']],
    ['pnpm exec -- vitest run', ['vitest run']],
    ['pnpm --filter a exec vitest', ['vitest in null']],
    ['pnpm turbo run lint test', ['<turbo>run lint test', '<lint>', '<test>']],
    ['turbo test --filter a', ['<test>']],
    ['run-p "lint" test', ['<lint>', '<test>']],
    ['concurrently -k "npm:lint" "cd a && jest"', ['<lint>', 'cd a', 'jest in a']],
    ['npm test || true', ['?<test>', 'true']],
    ['npm test | tee log', ['?<test>', 'tee log']],
    ['npm test 2>&1 >/dev/null', ['<test>']],
    ['npm test && npm run b\necho', ['?<test>', '<b>', 'echo']],
    ['npm test\nnpm run b', ['<test>', '<b>']],
    ['if [ x ]; then npm test; fi; jest', ['?[ x ]', '?<test>', 'jest']],
    ['! npm test', ['?<test>']],
    ['[ x ] && npm test\njest', ['?[ x ]', '?<test>', 'jest']],
    ['for p in a b; do jest; done', ['?for p in a b', '?jest']],
    ['t() { jest; }\nmocha', ['t', '?jest', 'mocha']],
    ['set +e\njest', ['?set +e', '?jest']],
    ['exit 0\njest', ['exit 0', '?jest']],
    ['echo $(jest)', ['?jest', 'echo $X']],
    ['(cd a && jest) && mocha', ['?cd a', 'jest in a', 'mocha']],
    ['cd "$DIR"; jest', ['cd $DIR', 'jest in null']],
    ['pushd a; jest; popd; mocha', ['pushd a', 'jest in a', 'popd in a', 'mocha in null']],
    ['cat <<EOF > x\nnpm test\nEOF\njest', ['cat', 'jest']],
    ["sh <<'EOF'\nnpm test\nEOF", ['sh', '<test>']],
    ['docker run x npm test', ['docker run x npm test', '??<test>']],
    ['ssh h "cd a; npm test"', ['ssh h cd a; npm test', '??cd a', '??<test> in a']],
  ])('%s', (text, expected) => {
    expect(read(text)).toEqual(expected);
  });

  it('loses a failure in a text that goes on after it', () => {
    expect(read('jest; echo', false)).toEqual(['?jest', 'echo']);
    expect(read('jest && echo', false)).toEqual(['jest', 'echo']);
  });

  it('stays fast on one long text', () => {
    // prettier-ignore
    const parts = ['$(', '`', '(', '(cd a ', '<<a\n', '<<a\na\n', '{ ', 'then ', 'npm exec ', 'x bash ', 'x a.sh ', 'pnpm x ', 'x "a b" ', '"$(', 'a && ', 'turbo a ', 'concurrently a '];
    for (const part of parts) {
      const { user } = process.cpuUsage();
      commandsIn({ text: part.repeat(100_000) });
      // The time of this process, so that a busy machine does not count.
      expect(process.cpuUsage().user - user).toBeLessThan(8_000_000);
    }
  });
});
