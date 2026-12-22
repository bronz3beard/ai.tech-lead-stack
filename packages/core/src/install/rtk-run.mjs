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

export const SWITCH_DOC =
  'https://github.com/bronz3beard/ai.tech-lead-stack/blob/main/docs/switch-to-npm.md#run-stack-tools-from-a-clone';

// The stack tools that the npm package can run, and the script of each in the
// package's scripts/ folder (scripts/stage-npm-package.mjs copies them there).
export const NPM_TOOLS = {
  'ai-impact-baseline': 'ai-impact-baseline.mjs',
  'check-slice': 'check-slice.mjs',
  'check-story': 'check-story.mjs',
  'delivery-forecast': 'delivery-forecast.mjs',
  'slice-baseline': 'slice-baseline.mjs',
};

/**
 * The stand-in calls the version of the package that wrote it, never
 * `@latest`: the tools then take the flags that the installed skills name.
 * `init` writes it again after an upgrade.
 */
const rtkRunStub = (version) => `#!/bin/bash
# Written by \`tech-lead-stack init\`; \`tech-lead-stack uninstall --apply\` removes it.
if [ "$1" = run ]; then
  case "$2" in
    ${Object.keys(NPM_TOOLS).join('|')})
      shift
      exec npx -y tech-lead-stack@${version} tool "$@"
      ;;
  esac
fi
echo "rtk-run: this tool needs a cloned stack (it is not in the npm package): ${SWITCH_DOC}" >&2
exit 2
`;

export const rtkRunPath = (dir) => path.join(dir, '.ai', 'rtk-run');

/** Returns 'written', 'same' or 'kept' (see copies.mjs). */
export const writeRtkRunStub = ({ projectDir, manifest, version }) => {
  if (!/^\d+\.\d+\.\d+/.test(version ?? ''))
    throw new Error(
      'the stand-in needs the version of the package that writes it'
    );
  return writeOwned({
    to: rtkRunPath(projectDir),
    content: rtkRunStub(version),
    manifest,
    mode: 0o755,
  });
};
