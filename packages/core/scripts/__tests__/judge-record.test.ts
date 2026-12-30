/** The record of the measured critic is kept in the repository. It must rest on
 * labels that are there, about plans that are there, with rates that prove
 * something. */
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  judgeCalibrationSchema,
  labelRowSchema,
  ratesIn,
} from '../../src/lib/eval-harness/judge-calibration';
import { readPlans } from '../critic-labels';

const repository = path.join(__dirname, '../../../..');
const CALIBRATION = '.ai/judge-calibration.json';

/** One line per record that proves nothing, and why. */
function problemsIn(root: string): string[] {
  const read = (file: string) => readFileSync(path.join(root, file), 'utf8');
  const known = new Set(
    readPlans(path.join(root, 'defect-library/plans')).map((p) => p.id)
  );
  const { records } = judgeCalibrationSchema.parse(
    JSON.parse(read(CALIBRATION))
  );
  return records.flatMap(({ modelId, labelsFile }) => {
    let text: string;
    try {
      text = read(labelsFile);
    } catch {
      return [`${modelId}: ${labelsFile} is missing`];
    }
    const rows = text
      .trim()
      .split('\n')
      .map((line) => labelRowSchema.parse(JSON.parse(line)));
    const strange = [...new Set(rows.map((r) => r.id))].filter(
      (id) => !known.has(id)
    );
    const { isProof, detail } = ratesIn(rows);
    return [
      ...strange.map((id) => `${modelId}: ${id} is not in the defect library`),
      ...(isProof ? [] : [`${modelId}: ${detail}`]),
    ];
  });
}

it('every record of a measured critic proves something', () => {
  expect(problemsIn(repository)).toEqual([]);
});

describe('a record is refused', () => {
  let root: string;
  let labels: string;
  beforeEach(() => {
    root = mkdtempSync(path.join(os.tmpdir(), 'judge-record-'));
    for (const file of [CALIBRATION, 'defect-library'])
      cpSync(path.join(repository, file), path.join(root, file), {
        recursive: true,
      });
    const { records } = JSON.parse(
      readFileSync(path.join(root, CALIBRATION), 'utf8')
    );
    labels = path.join(root, records[0].labelsFile);
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));
  const change = (find: RegExp, put: string) =>
    writeFileSync(labels, readFileSync(labels, 'utf8').replace(find, put));

  it.each<[string, () => void, RegExp]>([
    ['without its labels', () => rmSync(labels), /jsonl is missing$/],
    [
      'with a plan that is not there',
      () => change(/DL-001/g, 'DL-999'),
      /DL-999 is not in the defect library$/,
    ],
    [
      'when the critic always says yes',
      () => change(/"judge":false/g, '"judge":true'),
      /That proves nothing/,
    ],
  ])('%s', (_, spoil, why) => {
    expect(problemsIn(root)).toEqual([]);
    spoil();
    expect(problemsIn(root)).toEqual([expect.stringMatching(why)]);
  });
});
