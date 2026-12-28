import { pythonStep } from '../python-ci';

const step = (run: string, scripts: Record<string, string> = {}) => {
  const manifests = [{ dir: '', scripts }];
  const { runs, understood } = pythonStep({ run, manifests });
  return understood ? (runs ?? 'none') : 'unknown';
};

describe('pythonStep', () => {
  it.each([
    ['pytest', 'pytest'],
    ['pytest -q tests --cov=svc', 'pytest'],
    ['python -m pytest', 'pytest'],
    ['python3.14 -m unittest discover', 'unittest'],
    ['PYTHONPATH=. uv run pytest', 'pytest'],
    ['poetry run python -m pytest', 'pytest'],
    ['coverage run -m pytest', 'pytest'],
    ['python manage.py test', 'unittest'],
    ['python3 ./manage.py test chat -v 2', 'unittest'],
    ['./manage.py test', 'unittest'],
    ['uv run manage.py test', 'unittest'],
    ['poetry run python manage.py test', 'unittest'],
    ['coverage run --source=. manage.py test', 'unittest'],
    ['python manage.py test --help', 'none'],
    ['python manage.py test_mail', 'unknown'],
    ['python manage.py migrate', 'unknown'],
    ['python backend/manage.py test', 'unknown'],
    ['pip install -e .\npytest \\\n  -x', 'pytest'],
    ['pytest 2>&1', 'pytest'],
    ['pip install pytest', 'none'],
    ['echo "pytest"', 'none'],
    ['# pytest', 'none'],
    ['pytest --version', 'none'],
    ['npx jest', 'none'],
    ['npm ci && npx eslint .', 'none'],
    ['make test', 'unknown'],
    ['tox', 'unknown'],
    ['nox -s tests', 'unknown'],
    ['./scripts/test.sh', 'unknown'],
    ['python scripts/run_tests.py', 'unknown'],
    ['docker compose run app pytest', 'unknown'],
    ['${{ matrix.command }}', 'unknown'],
    ['echo "$(pytest)"', 'unknown'],
    ['uv tool run tox', 'unknown'],
    ['curl -s x | bash', 'unknown'],
    ['pytest || true', 'unknown'],
    ['pytest | tee log', 'unknown'],
    ['npm test', 'unknown'],
    ['pytest && echo ok || true', 'unknown'],
    ['set +e\npytest\ntrue', 'unknown'],
    ['cat <<EOF\npytest\nEOF', 'unknown'],
    ['echo "first\npytest\nlast"', 'unknown'],
    ['pytest --doctest-modules svc', 'unknown'],
    ['if [ "$E" = push ]; then\n  pytest\nfi', 'unknown'],
    ['run_tests() {\n  pytest\n}\necho done', 'unknown'],
    ['exit 0\npytest', 'unknown'],
    ['set +o errexit\npytest\ntrue', 'unknown'],
    ['cd web && pytest', 'pytest'],
    ["pytest # it's fine", 'pytest'],
    ['pytest && echo ok', 'pytest'],
    ['pytest && echo ok\necho done', 'unknown'],
    ['cd web &&\npytest\necho done', 'unknown'],
    ['pytest\necho done', 'pytest'],
    ['pip install -e .[dev]\npytest --cov=${PKG}', 'pytest'],
    ['[ "$E" = push ] && pytest', 'unknown'],
    ['test -n "$E" && pytest', 'unknown'],
    ['false && pytest', 'unknown'],
    ['(\n  pytest\n) || true', 'unknown'],
    ['{\n  pytest\n} || true', 'unknown'],
    ['set -x +e\npytest\necho done', 'unknown'],
    ['pytest ||\n  true', 'unknown'],
  ])('%j → %s', (run, expected) => {
    expect(step(run)).toBe(expected);
  });

  it('looks a package script up, one level deep', () => {
    expect(step('npm test', { test: 'pytest' })).toBe('pytest');
    expect(step('pnpm run lint', { lint: 'eslint .' })).toBe('none');
    expect(step('npm test', { pretest: 'pytest', test: 'jest' })).toBe(
      'pytest'
    );
    // A package script goes on after a failed command.
    expect(step('npm test', { test: 'pytest; echo done' })).toBe('unknown');
    for (const run of [
      'pnpm -r test',
      'cd web && npm test',
      'npm test -w web',
      'npm --prefix web test',
      'npm run test --workspace=web',
      'pnpm -C web test',
      'pnpm --dir web test',
    ])
      expect(step(run, { test: 'jest' })).toBe('unknown');
    expect(step('npm test', { test: 'npm run all', all: 'pytest' })).toBe(
      'unknown'
    );
  });

  it('stays fast on a hostile 1 MB step', () => {
    const { user } = process.cpuUsage();
    for (const part of [
      'a=b ',
      '${{ ',
      '"',
      'coverage run -a ',
      '> ',
      '\\\n',
      '1',
      '&& \n',
      'set -x ',
      '${A',
    ])
      step(part.repeat(1_000_000 / part.length));
    step('npm test;'.repeat(20_000), { test: 'pytest;'.repeat(100_000) });
    // The time of this process, so that a busy machine does not count.
    expect(process.cpuUsage().user - user).toBeLessThan(11 * 2_000_000);
  });
});
