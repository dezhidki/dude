// A save replaces the whole draft, files and all. With a lot of files, saves wait so typing doesn't re-upload them every pause.
const BIG = 1048576,
  GAP = 30000;

export const draftDelay = (fileBytes: number, sinceLastSave: number) =>
  fileBytes > BIG ? Math.max(2000, GAP - sinceLastSave) : 2000;

// A forwarded file that arrives after you left: save the draft again unless the mail is gone.
export const lateFileSave = (open: boolean, sent?: boolean, discarded?: boolean) => !open && !sent && !discarded;
