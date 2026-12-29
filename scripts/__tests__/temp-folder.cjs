/**
 * One temporary folder for a whole test run, removed when the run ends.
 *
 * Many tests make folders with `mkdtemp(os.tmpdir())` and leave them there.
 * Loaded before the tests (`node --require`, or by a Jest config), this points
 * TMPDIR at one new folder; the programs the tests start use the same one.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

if (!process.env.TLS_TEST_TEMP) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'tls-t-'));
  process.env.TMPDIR = process.env.TLS_TEST_TEMP = folder;
  process.on('exit', () => {
    try {
      fs.rmSync(folder, { recursive: true, force: true, maxRetries: 3 });
    } catch (error) {
      console.error(`The test folder ${folder} is left over: ${error.message}`);
    }
  });
}
