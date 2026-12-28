import path from 'node:path';

import ts from 'typescript';

import type { Files } from './graph-of';

/** A folder of this package that is not on the disk, so the repositories in it
 * find the real types of `ai`, `zod` and Node. */
const ROOT = path.join(__dirname, '.recipes');

const OPTIONS: ts.CompilerOptions = {
  strict: true,
  noEmit: true,
  skipLibCheck: true,
  allowJs: true,
  allowImportingTsExtensions: true,
  target: ts.ScriptTarget.ESNext,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  types: ['node'],
};

/** What `tsc` says about the TypeScript in each repository, as `<name>/<file>:
 * <message>`. All in one program: the types of the libraries load once. */
export function typeErrors(repos: Record<string, Files>): string[] {
  const texts = new Map(
    Object.entries(repos).flatMap(([name, files]) =>
      Object.entries(files)
        .filter(([file]) => /\.[cm]?tsx?$/.test(file))
        .map(([file, text]) => [path.join(ROOT, name, file), text] as const)
    )
  );
  const host = ts.createCompilerHost(OPTIONS);
  const disk = { ...host };
  host.fileExists = (file) => texts.has(file) || disk.fileExists(file);
  host.readFile = (file) => texts.get(file) ?? disk.readFile(file);
  // Else it does not look for a file in a folder that is not on the disk.
  host.directoryExists = (dir) =>
    dir.startsWith(ROOT) || (disk.directoryExists?.(dir) ?? true);
  const program = ts.createProgram([...texts.keys()], OPTIONS, host);
  return [...texts.keys()].flatMap((file) => {
    const sf = program.getSourceFile(file);
    return [
      ...program.getSyntacticDiagnostics(sf),
      ...program.getSemanticDiagnostics(sf),
    ].map(
      (d) =>
        `${path.relative(ROOT, file)}: ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`
    );
  });
}
