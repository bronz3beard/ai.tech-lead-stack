/**
 * Retro gate (retro plan R6b): `scripts/retro-gate.sh <proposals.json>` in a terminal the human
 * opened. Exit 3 without a TTY or when preflight refuses a file, 1 for an invalid file or Ctrl-D
 * (nothing written), 2 for other use. Each draft needs a typed approve, reject or skip.
 */
import { stdin as input, stdout as output } from 'node:process';
import { createInterface } from 'node:readline/promises';

import { INBOX, preflight, runGate } from '../src/lib/retro/gate';

async function main(args: string[]): Promise<number> {
  if (!input.isTTY || !output.isTTY) {
    console.error('retro-gate: run this in a terminal you opened yourself');
    return 3;
  }
  if (args.length !== 1) {
    console.error('Usage: retro-gate <proposals.json>');
    return 2;
  }
  const proposals = await preflight(args[0]);
  if (typeof proposals === 'number') return proposals;
  const rl = createInterface({ input, output });
  const stopped = () => {
    console.error('\nStopped; nothing written.');
    process.exit(1);
  };
  rl.once('close', stopped);
  try {
    const summary = await runGate({
      proposals,
      inbox: INBOX,
      date: new Date().toISOString().slice(0, 10),
      ask: (question) => rl.question(question),
      show: (text) => console.log(text),
    });
    console.log(summary);
    return 0;
  } finally {
    rl.off('close', stopped);
    rl.close();
  }
}

main(process.argv.slice(2)).then((code) => process.exit(code));
