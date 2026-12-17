// ---------- what a command is ----------
// Each screen's commands (commands/*.ts) are made from these; commands.ts puts them in one table.

import type { Props, Schema, Values, ValuesOf } from '../../inputs.ts';

/** a line in the palette: its name, keys, other words it's found by, when it shows, what it does */
export interface Row {
  t: string;
  k?: readonly string[];
  a?: readonly (string | undefined)[];
  lbl?: string;
  when?: () => boolean;
  run: () => unknown;
}

/**
 * one of dude's actions, by a stable id. `run()` is the keys' and the palette's path: it acts on the selection, and
 * gathers what it needs with a picker or a form. `apply(v)` is a plan step's (runCommand): it acts on what its inputs
 * name, never the selection. An input named `target` with a `ref` names the existing thing it acts on.
 */
export interface Command extends Row {
  id: string;
  /** none: never offered to an LLM, as it moves the view, reaches past it, is a setting or a picker */
  inputs?: Schema;
  /** makes something new, so it is offered in any view */
  creates?: true;
  /** outward or destructive; a function decides it from the inputs */
  marked?: true | ((v: Values) => boolean);
  run: () => unknown;
  /** a plan step's run, with the inputs runCommand checked; it comes with inputs */
  apply?: (v: Values) => unknown;
}

/** a command with inputs: its apply and marked get them typed, as runCommand's valuesError checked them */
export const takes = <const I extends string, P extends Props, R extends keyof P & string>(
  c: Omit<Command, 'inputs' | 'marked' | 'apply'> & {
    id: I;
    inputs: Schema<P, R>;
    marked?: true | ((v: ValuesOf<P, R>) => boolean);
    apply: (v: ValuesOf<P, R>) => unknown;
  },
) => c as unknown as Command & { id: I };

// written out in full (not the rows made from folders and the like): their ids are CommandId
export const table = <const T extends readonly Command[]>(t: T) => t;

/** a plan step's refusal: the reason the key's path would toast, thrown ('' goes on) */
export function refuse(why: string) {
  if (why) {
    throw new Error(why);
  }
}
