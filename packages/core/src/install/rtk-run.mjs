/**
 * `.ai/rtk-run` for a project set up by `tech-lead-stack init` (npm).
 *
 * Skills and docs tell agents to run stack tools with `./.ai/rtk-run`. A clone
 * install gets the real wrapper through its `.ai` link. The npm package ships
 * no scripts/ for a wrapper to run, so init writes one that says so and fails,
 * rather than leaving the command missing.
 */
import path from 'node:path';

import { writeOwned } from './copies.mjs';

export const SWITCH_DOC =
  'https://github.com/bronz3beard/ai.tech-lead-stack/blob/main/docs/switch-to-npm.md#run-stack-tools-from-a-clone';

export const RTK_RUN_STUB = `#!/bin/bash
# Written by \`tech-lead-stack init\`; \`tech-lead-stack uninstall --apply\` removes it.
echo "rtk-run needs a cloned stack (scripts are not in the npm package): ${SWITCH_DOC}" >&2
exit 2
`;

export const rtkRunPath = (dir) => path.join(dir, '.ai', 'rtk-run');

/** Returns 'written', 'same' or 'kept' (see copies.mjs). */
export const writeRtkRunStub = ({ projectDir, manifest }) =>
  writeOwned({
    to: rtkRunPath(projectDir),
    content: RTK_RUN_STUB,
    manifest,
    mode: 0o755,
  });
