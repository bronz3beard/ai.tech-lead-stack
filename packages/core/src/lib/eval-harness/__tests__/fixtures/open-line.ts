/** Whether a line of a recipe ends the program with the words `Not written yet`.
 * Without one of these words before them, or behind a comment mark, they are a
 * text like any other. */
export const isStop = (line: string) =>
  /\b(?:throw|raise|panic|fail|Fatal|TODO)\b[^;]{0,80}?["'`]Not written yet/.test(
    line
  ) && !/^\s*(?:\/[/*]|[#*]\s)/.test(line);
