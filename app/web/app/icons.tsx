// Icons: one set (lucide, ISC licence), one size and one stroke, set in style.css (.i). As components: <ic.mail />.
import type { JSX } from '@solidjs/web';

const icon = (shape: () => JSX.Element) => () => (
  <svg class="i" viewBox="0 0 24 24" aria-hidden="true">
    {shape()}
  </svg>
);

export const ic = {
  mail: icon(() => (
    <>
      <rect x="2" y="4" width="20" height="16" rx="2" />
      <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
    </>
  )),
  cal: icon(() => (
    <>
      <path d="M8 2v4M16 2v4M3 10h18" />
      <rect x="3" y="4" width="18" height="18" rx="2" />
    </>
  )),
  todo: icon(() => (
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="m9 12 2 2 4-4" />
    </>
  )),
  note: icon(() => (
    <>
      <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" />
      <path d="M14 2v4a2 2 0 0 0 2 2h4M16 13H8M16 17H8M10 9H8" />
    </>
  )),
  menu: icon(() => <path d="M4 6h16M4 12h16M4 18h16" />),
  pen: icon(() => <path d="M12 20h9M16.4 3.6a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />),
  search: icon(() => (
    <>
      <circle cx="11" cy="11" r="8" />
      <path d="m21 21-4.3-4.3" />
    </>
  )),
  clip: icon(() => (
    <path d="m21.4 11.1-9.2 9.1a6 6 0 0 1-8.5-8.4l8.6-8.6a4 4 0 0 1 5.6 5.7l-8.6 8.5a2 2 0 0 1-2.8-2.8l8.5-8.5" />
  )),
  clock: icon(() => (
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="M12 6v6l4 2" />
    </>
  )),
  check: icon(() => <path d="M20 6 9 17l-5-5" />),
  more: icon(() => (
    <>
      <circle cx="5" cy="12" r="1" />
      <circle cx="12" cy="12" r="1" />
      <circle cx="19" cy="12" r="1" />
    </>
  )),
  star: icon(() => <path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.3l-5.9 3.2 1.2-6.5L2.5 9.4l6.6-.9z" />),
  reply: icon(() => (
    <>
      <path d="m9 17-5-5 5-5" />
      <path d="M20 18v-2a4 4 0 0 0-4-4H4" />
    </>
  )),
  replyAll: icon(() => (
    <>
      <path d="m7 17-5-5 5-5M12 17l-5-5 5-5" />
      <path d="M22 18v-2a4 4 0 0 0-4-4H7" />
    </>
  )),
  forward: icon(() => (
    <>
      <path d="m15 17 5-5-5-5" />
      <path d="M4 18v-2a4 4 0 0 1 4-4h12" />
    </>
  )),
  plus: icon(() => <path d="M5 12h14M12 5v14" />),
  x: icon(() => <path d="M18 6 6 18M6 6l12 12" />),
  trash: icon(() => <path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />),
  folderPlus: icon(() => (
    <>
      <path d="M12 10v6M9 13h6" />
      <path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.7-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" />
    </>
  )),
  person: icon(() => (
    <>
      <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
      <circle cx="12" cy="7" r="4" />
    </>
  )),
  pin: icon(() => (
    <>
      <path d="M20 10c0 5-5.5 10.2-7.4 11.8a1 1 0 0 1-1.2 0C9.5 20.2 4 15 4 10a8 8 0 0 1 16 0" />
      <circle cx="12" cy="10" r="3" />
    </>
  )),
  lines: icon(() => <path d="M21 6H3M15 12H3M17 18H3" />),
  download: icon(() => <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3" />),
  drop: icon(() => (
    <>
      <path d="m12 9-8.4 8.4A2 2 0 0 0 3 18.8V20a1 1 0 0 0 1 1h1.2a2 2 0 0 0 1.4-.6L15 12" />
      <path d="m18 9 .4.4a1 1 0 1 1-3 3l-3.8-3.8a1 1 0 1 1 3-3l.4.4 3.4-3.4a1 1 0 1 1 3 3z" />
    </>
  )),
  back: icon(() => <path d="m12 19-7-7 7-7M19 12H5" />),
  up: icon(() => <path d="m18 15-6-6-6 6" />),
  down: icon(() => <path d="m6 9 6 6 6-6" />),
  left: icon(() => <path d="m15 18-6-6 6-6" />),
  right: icon(() => <path d="m9 18 6-6-6-6" />),
};
