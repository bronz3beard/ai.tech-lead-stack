/**
 * Where skills write in a project: `<project>/.tls/output/<skill>/`. Never
 * under `.ai`: in a linked project `.ai` is a link into a toolbox clone that
 * every linked project shares (D80). Git ignores the folder through
 * `.tls/.gitignore`, which holds `*`; the project's own `.gitignore` is never
 * touched. No imports: validate-findings keeps its offline import graph.
 */
export const TLS_OUTPUT = '.tls/output';
