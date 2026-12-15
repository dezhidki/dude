// An error as a toast says it. Pure, no DOM: the tests load it under node.

/** its message, without what Electron puts before an error from the mail engine */
export const errText = (e: unknown) =>
  String((e as Error)?.message || e).replace(/^Error invoking remote method 'mail': (Error: )?/, '');

/** the text as a sentence: a full stop at its end, added only when it ends in none (nor in ? or !) */
export const fullStop = (s: string) => {
  const t = s.trimEnd();
  return /[.!?]$/.test(t) ? t : `${t}.`;
};
