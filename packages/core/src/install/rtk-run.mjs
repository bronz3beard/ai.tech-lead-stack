/**
 * `.ai/rtk-run` for a project set up by `tech-lead-stack init` (npm).
 *
 * Skills and docs tell agents to run stack tools with `./.ai/rtk-run`. A clone
 * install gets the real wrapper through its `.ai` link. The npm package ships
 * only the scripts in NPM_TOOLS, so init writes a wrapper that forwards
 * `run <tool>` for those to `tech-lead-stack tool`, and says so and fails for
 * every other tool, rather than leaving the command missing.
 */
import path from 'node:path';

import { writeOwned } from './copies.mjs';

export const SWITCH_DOC = 'docs/switch-to-npm.md#run-stack-tools-from-a-clone';

// The stack tools that the npm package can run, and the script of each in the
// package's scripts/ folder (scripts/stage-npm-package.mjs copies them there).
// eval-harness is built instead, by packages/core/scripts/build-mcp-server.mjs,
// and is in the package's dist/ folder.
export const NPM_TOOLS = {
  'ai-impact-baseline': 'ai-impact-baseline.mjs',
  'check-design-budgets': 'check-design-budgets.mjs',
  'check-slice': 'check-slice.mjs',
  'check-story': 'check-story.mjs',
  'delivery-forecast': 'delivery-forecast.mjs',
  'eval-harness': 'eval-harness.mjs',
  'slice-baseline': 'slice-baseline.mjs',
};

/**
 * The stand-in calls `spec`, the package the MCP server runs (`npmPackage` in
 * cli/init-plan.ts), never `@latest`: the tools then take the flags that the
 * skills of that server name. `init` writes it again after an upgrade.
 */
const rtkRunStub = (spec) => `#!/bin/bash
# Written by \`tech-lead-stack init\`; \`tech-lead-stack uninstall --apply\` removes it.
if [ "$1" = run ]; then
  case "$2" in
    ${Object.keys(NPM_TOOLS).join('|')})
      shift
      exec npx -y ${spec} tool "$@"
      ;;
  esac
fi
echo "rtk-run: this tool needs a cloned stack (it is not in the npm package); see ${SWITCH_DOC} in the toolbox repository" >&2
exit 2
`;

export const rtkRunPath = (dir) => path.join(dir, '.ai', 'rtk-run');

/** Returns 'written', 'same' or 'kept' (see copies.mjs). */
export const writeRtkRunStub = ({ projectDir, manifest, spec }) => {
  if (!/^tech-lead-stack@\d+$/.test(spec ?? ''))
    throw new Error('the stand-in needs the package the MCP server runs');
  return writeOwned({
    to: rtkRunPath(projectDir),
    content: rtkRunStub(spec),
    manifest,
    mode: 0o755,
  });
};
