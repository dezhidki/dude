// The window's side of the looks worker (looks-worker.ts): one worker for every box and every mail. A job has 1 s from
// when it is asked. One still unanswered then gets null, and the worker is killed: Lezer can't be stopped any other way.
// The jobs that waited behind it go to a new worker, each still in its own 1 s.
import type { Ask, Marks } from './looks-worker.ts';

const DEADLINE = 1000;
const jobs = new Map<number, { ask: Ask; done: (out: unknown) => void }>();
let worker: Worker | null = null,
  lastJob = 0; // the id of the last job asked

function start() {
  try {
    worker = new Worker(new URL('./looks-worker.ts', import.meta.url));
  } catch {
    return; // no worker here: each job gets null at its deadline
  }
  worker.onmessage = ({ data }: MessageEvent<{ id: number; out: unknown }>) => jobs.get(data.id)?.done(data.out);
  // it didn't load (its file missing from a build): every job waiting gets null now, not at its deadline, and the next
  // job asked starts another
  worker.onerror = () => {
    worker?.terminate();
    worker = null;
    for (const j of [...jobs.values()]) {
      j.done(null);
    }
  };
  for (const [id, j] of jobs) {
    worker.postMessage({ id, ask: j.ask });
  }
}

function ask<T>(a: Ask): Promise<T | null> {
  const id = ++lastJob;
  return new Promise((done) => {
    const timer = setTimeout(() => {
      jobs.delete(id);
      done(null);
      worker?.terminate();
      worker = null;
      // one new worker after every job that ran out at this moment, not one per job: each would kill the last
      setTimeout(() => {
        if (!worker && jobs.size) {
          start();
        }
      });
    }, DEADLINE);
    jobs.set(id, {
      ask: a,
      done: (out) => {
        clearTimeout(timer);
        jobs.delete(id);
        done(out as T | null);
      },
    });
    if (worker) {
      worker.postMessage({ id, ask: a });
    } else {
      start();
    }
  });
}

/** a box's marks and code colours */
export const marks = (doc: string) => ask<Marks>({ marks: doc });
/** a mail's sent HTML (toHtml) */
export const html = (text: string) => ask<string>({ html: text });
/** whether a URL pasted over from..to makes a link */
export const linkable = (doc: string, from: number, to: number) => ask<boolean>({ link: doc, from, to });

// started with the window, so the first box opened has its looks at once
if (typeof Worker !== 'undefined') {
  start();
}
