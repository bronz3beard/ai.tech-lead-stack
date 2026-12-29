/** What a detector says about a check it did not prove to be there. */
export interface Note {
  touchpointId: string;
  /** A rung id or an LR7 check id. */
  rung: string;
  /** `unknown`: something may do it. `absent`: it was looked for and is not there. */
  state: 'unknown' | 'absent';
  /** The files, or `<name> <file>:<line>`, a person has to open. */
  evidence: string[];
}

/** The `unknown` note for one check of one touchpoint, or none without
 * evidence. */
export const unknownNote = ({
  touchpointId,
  rung,
  evidence,
}: Omit<Note, 'state'>): Note[] =>
  evidence.length === 0
    ? []
    : [
        {
          touchpointId,
          rung,
          state: 'unknown',
          evidence: [...new Set(evidence)].sort(),
        },
      ];

/** Why an eval that asks for an answer proves nothing about it. */
export const ONLY_SHOWN = 'it only shows or keeps its answers';
export const ONLY_THERE = 'it only looks whether there is an answer';
