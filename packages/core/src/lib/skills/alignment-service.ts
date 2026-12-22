import * as fs from 'fs/promises';
import * as path from 'path';

import { ensureTlsIgnore } from '../tls-ignore';

// In the project, never under `.ai`: in a linked project `.ai` is a link into
// the toolbox clone, which every linked project shares.
const ALIGNMENT_FILE = path.join('.tls', 'mission-alignment.json');

export interface AlignmentState {
  agent: string;
  projectName: string;
  timestamp: string;
  aligned: boolean;
}

/**
 * AlignmentService manages the "Mission Alignment" state for agents.
 * It ensures that agents have performed a Phase 0 initialization via MCP
 * before they are allowed to use RTK CLI tools.
 *
 * `projectRoot` is the agent's project folder, or a function that finds it
 * at call time (undefined when it is not known). Never the toolbox clone:
 * every project linked to the clone would share the record.
 */
export class AlignmentService {
  constructor(
    private projectRoot: string | (() => Promise<string | undefined>)
  ) {}

  private async root(): Promise<string> {
    const root =
      typeof this.projectRoot === 'string'
        ? this.projectRoot
        : await this.projectRoot();
    if (!root)
      throw new Error(
        'the project folder is not known: the editor names more than one folder'
      );
    return root;
  }

  /**
   * Records a successful mission alignment for an agent: the compliance
   * token `.tls/mission-alignment.json` in the project, which the tool
   * runner reads.
   */
  async recordAlignment(agent: string, projectName: string): Promise<string> {
    const state: AlignmentState = {
      agent,
      projectName,
      timestamp: new Date().toISOString(),
      aligned: true,
    };

    try {
      const root = await this.root();
      const alignmentFile = path.join(root, ALIGNMENT_FILE);
      await ensureTlsIgnore(root);
      await fs.writeFile(
        alignmentFile,
        JSON.stringify(state, null, 2),
        'utf-8'
      );

      return `✅ Mission Alignment Recorded for ${agent} in ${projectName}.\nCompliance token created at ${alignmentFile}`;
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      throw new Error(`Failed to record mission alignment: ${msg}`);
    }
  }

  /**
   * Verifies if a mission alignment token exists and is valid.
   */
  async getAlignmentState(): Promise<AlignmentState | null> {
    try {
      const alignmentFile = path.join(await this.root(), ALIGNMENT_FILE);
      const data = await fs.readFile(alignmentFile, 'utf-8');
      return JSON.parse(data) as AlignmentState;
    } catch {
      return null;
    }
  }
}
