/** What a detector says about a check it did not prove to be there. */
export interface Note {
  touchpointId: string;
  /** A rung id, for example `CL-GATE`. */
  rung: string;
  /** `unknown`: something may do it. `absent`: it was looked for and is not there. */
  state: 'unknown' | 'absent';
  /** The files, or `<name> <file>:<line>`, a person has to open. */
  evidence: string[];
}
