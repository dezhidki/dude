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
  /** destructive; a function decides it from the inputs. A step that mails people is marked too (mails) */
  marked?: true | ((v: Values) => boolean);
  /** it mails other people: what goes (invites, mail), and to whom for the inputs ([]: no one) once the plan's steps
   * before it ran. always: each run mails. A plan step that mails runs only when the typed line says send */
  mails?: Mails;
  /** a plan step that would mail with no send said: made ready for the user to send, as a draft is. With none, the
   * step is refused */
  prepare?: (v: Values) => unknown;
  /** before the plan shows a step: its inputs as they will run and show (those it puts right: a note's path for its
   * name), or throws why it can't run. apply checks again: this may not have run, and things change meanwhile */
  ready?: (v: Values, before: Before) => Partial<Values> | Promise<Partial<Values>>;
  run: () => unknown;
  /** a plan step's run, with the inputs runCommand checked; it comes with inputs */
  apply?: (v: Values) => unknown;
}

export interface Mails {
  what: string;
  always?: true;
  /** null: it mails people not known till load ran */
  to: (v: Values, before?: Before) => string[] | null;
  /** fetches who to() names (an event's guests): before the plan shows the step, and again before it runs */
  load?: (v: Values) => Promise<void>;
}

/** a plan's steps before this one, which run first */
export type Before = { command: string; inputs: Values }[];

/** a command with inputs: its apply and marked get them typed, as runCommand's valuesError checked them */
export const takes = <const I extends string, P extends Props, R extends keyof P & string>(
  c: Omit<Command, 'inputs' | 'marked' | 'mails' | 'prepare' | 'ready' | 'apply'> & {
    id: I;
    inputs: Schema<P, R>;
    marked?: true | ((v: ValuesOf<P, R>) => boolean);
    mails?: Omit<Mails, 'to' | 'load'> & {
      to: (v: ValuesOf<P, R>, before?: Before) => string[] | null;
      load?: (v: ValuesOf<P, R>) => Promise<void>;
    };
    prepare?: (v: ValuesOf<P, R>) => unknown;
    ready?: (v: ValuesOf<P, R>, before: Before) => Partial<ValuesOf<P, R>> | Promise<Partial<ValuesOf<P, R>>>;
    apply: (v: ValuesOf<P, R>) => unknown;
  },
) => c as unknown as Command & { id: I };

// written out in full (not the rows made from folders and the like): their ids are CommandId
export const table = <const T extends readonly Command[]>(t: T) => t;
