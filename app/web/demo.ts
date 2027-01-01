// Demo mailbox used when the app runs in a plain browser (no desktop mail engine).
// Same interface as the desktop bridge in desktop/preload.js.

import { mid } from '../desktop/addresses.ts';
import type {
  Action,
  Attachment,
  Backend,
  CalEvent,
  EventInput,
  Guest,
  Images,
  Invite,
  NoteFile,
  NoteLock,
  Notes,
  NotesDiff,
  NotesFolder,
  OutMsg,
  Person,
  Repeat,
  ShowAs,
  Thread,
} from './api.ts';
import { edOf } from './editor.ts';
import { PICTURE_FILE } from './notelinks.ts';
import { occurrences } from './repeat.ts';
import { toPeople } from './reply.ts';
import { matchQuery } from './search.ts';

const now = Date.now(),
  H = 3600e3,
  D = 24 * H;

const P = (name: string, address: string): Person => ({ name, address });
const me = P('You', 'you@example.edu');

const people = {
  maya: P('Maya Lindqvist', 'maya.lindqvist@example.edu'),
  omar: P('Omar Haddad', 'omar@studio-north.example'),
  lena: P('Lena Virtanen', 'lena.virtanen@example.edu'),
  jun: P('Jun Park', 'jun.park@example.org'),
  priya: P('Priya Nair', 'priya@labmail.example'),
  tom: P('Tom Becker', 'tbecker@example.edu'),
  ana: P('Ana Costa', 'ana.costa@example.com'),
  git: P('CodeHost', 'notifications@codehost.example'),
  news: P('The Weekly Byte', 'hello@weeklybyte.example'),
  bank: P('Northbank', 'no-reply@northbank.example'),
  cal: P('Department Calendar', 'calendar@example.edu'),
  shop: P('Parcel Tracking', 'track@parcels.example'),
  sam: P('Sam Rivera', 'sam.rivera@gmail.com'),
};
// the whole department, as a reply to all of it has it: 89 colleagues and you
const staff = ['Aino', 'Mikko', 'Sofia', 'Juhani', 'Elina', 'Ahmed', 'Laura', 'Pekka', 'Hanna', 'Ville']
  .flatMap((f) =>
    ['Korhonen', 'Nieminen', 'Mäkinen', 'Hämäläinen', 'Laine', 'Heikkinen', 'Koskinen', 'Järvinen', 'Lehtonen'].map(
      (l) => P(`${f} ${l}`, `${f}.${l}@example.edu`.toLowerCase().replace(/ä/g, 'a')),
    ),
  )
  .slice(0, 89);

let seq = 0;

/** an email of the demo, before it's read */
interface DemoMsg {
  from: Person;
  to: Person[];
  cc?: Person[];
  bcc?: Person[];
  date: number;
  text: string;
  html?: string | null;
  invite?: Invite | null;
  attachments?: Attachment[];
}

interface MkOpts {
  unread?: boolean;
  starred?: boolean;
  list?: boolean;
  count?: number;
  files?: [string, string, number][];
  html?: string;
  invite?: Invite;
  msgs?: DemoMsg[];
  /** the last mail's To, Cc and Bcc: To is you, the rest empty, when not given */
  to?: Person[];
  cc?: Person[];
  bcc?: Person[];
}

type DemoThread = Thread & { messages: DemoMsg[] };

const mk = (folder: string, from: Person, subject: string, body: string, ago: number, o: MkOpts = {}): DemoThread => ({
  id: `d${++seq}`,
  folder,
  subject,
  from,
  to: [me],
  date: now - ago,
  unread: !!o.unread,
  starred: !!o.starred,
  list: !!o.list,
  count: o.count || 1,
  snippet: body.replace(/\s+/g, ' ').slice(0, 160),
  atts: (o.files || []).map((f) => ({ name: f[0], type: f[1], size: f[2] })),
  size: 4000 + (o.files || []).reduce((n, f) => n + f[2], 0),
  messages: (o.msgs || []).concat([
    {
      from,
      to: o.to || [me],
      cc: o.cc || [],
      bcc: o.bcc,
      date: now - ago,
      text: body,
      html: o.html || null,
      invite: o.invite || null,
      attachments: (o.files || []).map((f) => ({ filename: f[0], type: f[1], size: f[2] })),
    },
  ]),
});

const at = (dayOffset: number, h: number, m = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + dayOffset);
  d.setHours(h, m, 0, 0);
  return d.getTime();
};

const threads = [
  mk(
    'inbox',
    people.maya,
    'Draft of the thesis chapter 3',
    'Hi! I went through chapter 3 and left comments in the margins. The method section reads well; the evaluation needs one more baseline. Can we talk on Thursday?\n\nMaya',
    0.6 * H,
    { unread: true },
  ),
  mk(
    'inbox',
    people.git,
    '[dude/core] Pull request #214: faster thread list rendering',
    'jun-park requested your review on #214. Changes: virtualised rows, memoised date grouping, 38 files changed.',
    1.5 * H,
    { unread: true, list: true },
  ),
  mk(
    'inbox',
    people.omar,
    'Re: Poster layout',
    'Looks great. I nudged the title up a bit and swapped the fonts on the figure captions. Final PDF attached.\n\nOn Mon, Omar Haddad wrote:\n> Mostly! Could the title be larger?',
    3 * H,
    {
      unread: true,
      count: 3,
      files: [['poster-final.pdf', 'application/pdf', 248000]],
      html: '<div style="font-family:Calibri;color:#000000">Looks great. I nudged the title up a bit and swapped the fonts on the figure captions. Final PDF attached.</div><div id="appendonsend"></div><hr><div id="divRplyFwdMsg"><b>From:</b> Omar Haddad</div><div style="color:black">Mostly! Could the title be larger?</div>',
      msgs: [
        {
          from: me,
          to: [people.omar],
          date: now - 26 * H,
          text: 'Here is the first poster draft. Does the layout work for you?',
        },
        { from: people.omar, to: [me], date: now - 20 * H, text: 'Mostly! Could the title be larger?' },
      ],
    },
  ),
  mk(
    'inbox',
    people.cal,
    'Invitation: Research seminar @ Thu 14:00',
    'You have been invited to Research seminar. When: Thursday 14:00-15:30. Where: Lecture hall T2.',
    5 * H,
    {
      unread: true,
      invite: (() => {
        const start = at((11 - new Date().getDay()) % 7 || 7, 14); // next Thursday
        return {
          method: 'REQUEST',
          uid: 'demo-seminar',
          title: 'Research seminar',
          where: 'Lecture hall T2',
          start,
          end: start + 1.5 * H,
          organizer: { email: people.cal.address, name: 'Department Calendar' },
          attendees: [
            { email: people.maya.address, name: 'Maya Lindqvist', status: 'ACCEPTED' },
            { email: people.lena.address, name: 'Lena Virtanen', status: 'TENTATIVE' },
            { email: me.address, name: 'You', status: 'NEEDS-ACTION' },
          ],
        };
      })(),
    },
  ),
  mk(
    'inbox',
    people.lena,
    'Course assistants meeting notes',
    'Notes from today: exam dates confirmed, grading split by exercise set, next sync in two weeks.',
    22 * H,
    { starred: true },
  ),
  mk(
    'inbox',
    people.news,
    'Ten keyboard tricks you are not using yet',
    'This week: modal editing everywhere, why command palettes won, and a tiny tool that renames 2,000 files.',
    25 * H,
    {
      list: true,
      html: '<link rel="dns-prefetch" href="https://t.weeklybyte.example"><iframe srcdoc="&lt;link rel=&quot;dns-prefetch&quot; href=&quot;https://n.weeklybyte.example&quot;&gt;" width="1" height="1" frameborder="0"></iframe><table width="100%" bgcolor="#f4efe6" style="font-family:Georgia"><tr><td style="padding:24px"><img src="https://weeklybyte.example/logo.png" width="120" height="32" alt="The Weekly Byte"><h2 style="color:#222">The Weekly Byte</h2><p style="color:#333">This week: modal editing everywhere, why command palettes won, and a tiny tool that renames 2,000 files.</p></td></tr></table>',
    },
  ),
  mk('inbox', people.jun, 'Lunch on Friday?', 'There is a new noodle place next to the library. 12:15?', 27 * H, {
    unread: true,
  }),
  mk(
    'inbox',
    people.bank,
    'Your monthly statement is ready',
    'Your statement for this month is available in the online bank.',
    30 * H,
    { list: true },
  ),
  mk(
    'inbox',
    people.priya,
    'Dataset access',
    'I have added you to the shared bucket. Credentials are in the usual vault entry. Ping me if anything is missing.',
    2.2 * D,
  ),
  mk(
    'inbox',
    people.shop,
    'Your parcel is on its way',
    'Parcel 4471-XK has left the sorting centre and will arrive tomorrow between 9 and 14.',
    2.5 * D,
    { list: true },
  ),
  mk(
    'inbox',
    people.tom,
    'Re: Grant report deadline',
    'Thanks for the reminder. I will send my part by Monday morning.',
    3.1 * D,
    { count: 2, to: [...staff.slice(0, 40), me, ...staff.slice(40)], cc: [people.maya, people.priya, people.ana] },
  ),
  mk(
    'inbox',
    people.ana,
    'Photos from the hike',
    'Uploaded the photos from Saturday, the ridge shot came out really well!',
    4 * D,
    {
      files: [
        ['ridge.jpg', 'image/jpeg', 2400000],
        ['summit.jpg', 'image/jpeg', 1900000],
        ['route.gpx', 'application/gpx+xml', 52000],
      ],
    },
  ),
  mk(
    'inbox',
    people.git,
    '[dude/core] Issue #198 closed',
    'Issue "Search ignores diacritics" was closed by #205.',
    5 * D,
    { list: true },
  ),
  mk(
    'inbox',
    people.news,
    'Weekend reading list',
    'Long reads about calm software, latency budgets and the history of e-mail.',
    6 * D,
    { list: true },
  ),
  mk(
    'inbox',
    people.maya,
    'Room booking for the defence',
    'I booked the seminar room for the 12th, 10-12. Let me know if the committee needs another slot.',
    8 * D,
  ),
  mk('done', people.lena, 'Exercise set 4 solutions', 'Solutions are uploaded.', 9 * D),
  mk('sent', me, 'Re: Poster layout', 'Here is the first poster draft.', 26 * H, {
    to: [people.omar],
    bcc: [people.maya],
  }),
  // Priya's older mail, done: the side pane lists her five newest from any folder
  ...(
    [
      ['Bucket quota', 4],
      ['GPU queue this week', 11],
      ['Re: Dataset licence', 19],
      ['Lab meeting notes', 33],
      ['Annotation tool', 48],
      ['Welcome to the lab', 70],
    ] as const
  ).map(([subject, days]) => mk('done', people.priya, subject, `${subject}. See you in the lab.`, days * D)),
  mk('done', people.sam, 'Board games on Friday', 'Bring snacks.', 12 * D),
];

threads.forEach((t) => {
  if (t.folder === 'sent') {
    t.from = people.omar;
  }
});

const mine = { server: true, isOrganizer: true, isMeeting: false, response: 'Organizer' };

/** a demo event, with what calDetail() tells */
type DemoEvent = CalEvent & {
  org?: { name: string; email: string };
  att?: Guest[];
  guests?: string[];
  room?: Person | null;
};

const cal: DemoEvent[] = [
  ...[-3, -2, -1, 0, 1, 2, 3]
    .filter((o) => {
      const g = new Date(at(o, 9)).getDay();
      return g > 0 && g < 6;
    })
    .map((o) => ({
      ...mine,
      id: `cs${o}`,
      title: 'Standup',
      start: at(o, 9, 30),
      end: at(o, 9, 45),
      where: 'Room B204',
    })),
  {
    ...mine,
    id: 'cl',
    title: 'Lunch with Jun',
    start: at(0, 12, 15),
    end: at(0, 13),
    where: 'Noodle place',
    notes: 'Bring the receipts.\nAsk about the trip.',
  },
  {
    id: 'cm',
    server: true,
    isOrganizer: false,
    isMeeting: true,
    response: 'NoResponseReceived',
    title: 'Thesis chapter 3',
    start: at(1, 13),
    end: at(1, 14),
    where: 'https://meet.example.edu/maya',
    organizer: 'Maya Lindqvist',
    org: { name: 'Maya Lindqvist', email: people.maya.address },
    att: [
      { name: 'Maya Lindqvist', email: people.maya.address, status: 'ACCEPTED' },
      { name: 'You', email: me.address, status: 'NEEDS-ACTION' },
    ],
    notes: 'Go through the evaluation section and the missing baseline.',
  },
  { ...mine, id: 'cd', title: 'Writing day', start: at(2, 0), end: at(3, 0), allDay: true, showAs: 'away' },
  { ...mine, id: 'cg', title: 'Grading', start: at(-1, 14), end: at(-1, 16, 30), notes: 'Exercise set 4.' },
];

type Master = EventInput & { repeat: Repeat };
/** series id → its master (its first date and rule); its dates are in cal, with ids `<sid>_<start>`: a move of the
 * series gives them new ids, as Google's (`<master>_<original start>`) and Outlook's do */
const seriesOf = new Map<string, Master>();

/** puts a series' dates in cal, from its master, in place of the ones it had (none once the master is gone) */
function seriesDates(sid: string) {
  cal.splice(0, cal.length, ...cal.filter((e) => e.series !== sid));
  const m = seriesOf.get(sid);
  if (!m) {
    return;
  }
  const { repeat, ...ev } = m;
  // ponytail: a series with no end shows 60 dates in the demo
  occurrences({ ...ev, allDay: !!ev.allDay, repeat }, 60).forEach((o) => {
    cal.push({ ...mine, ...ev, isMeeting: ev.guests.length > 0, id: `${sid}_${o.start}`, series: sid, ...o });
  });
}

/** the series a date of cal belongs to */
const seriesAt = (id: string) => cal.find((x) => x.id === id)?.series ?? '';

// a yearly series, every … can't say it: today, all day
seriesOf.set('ty', {
  title: 'Team day',
  guests: [],
  start: at(0, 0),
  end: at(1, 0),
  allDay: true,
  repeat: { every: 'year', interval: 1 },
});
seriesDates('ty');

/** the room as calDetail tells it: one of the attendees */
const roomGuest = (r?: Person | null): Guest[] =>
  r ? [{ name: r.name, email: r.address, status: 'ACCEPTED', room: true }] : [];

/** a change to an event or a series, besides its time; a key left out stays as it was */
const kept = (e: { title: string; where?: string; notes?: string; showAs?: ShowAs }, ev: Partial<EventInput>) => ({
  title: ev.title ?? e.title,
  where: ev.where ?? e.where,
  notes: ev.notes ?? e.notes,
  showAs: ev.showAs ?? e.showAs,
  ...(ev.room !== undefined ? { room: ev.room } : {}),
});

const byId = (id: string) => threads.find((t) => t.id === id) as DemoThread;

/** a demo mail's Message-ID: its thread's id and its place there */
const midOf = (id: string, i: number) => `<${id}.${i}@demo.dude>`;

const pub = (t: DemoThread): Thread => {
  const { messages, ...rest } = t;
  return { ...rest, mids: messages.map((_, i) => midOf(t.id, i)) };
};

const folderList = [
  { name: 'Projects', path: 'projects' },
  { name: 'Receipts', path: 'receipts' },
  { name: 'Teaching', path: 'teaching' },
];

export const DemoBackend: Backend = {
  demo: true,
  async accounts() {
    (window as { __ed?: typeof edOf }).__ed = edOf; // smoke finds a writing box's editor with it
    (window as { __demo?: Backend }).__demo = DemoBackend; // smoke stands in a mail server's calls with it
    return [{ email: me.address, provider: 'demo', name: me.name }];
  },
  async signIn() {
    return { email: me.address, provider: 'demo' };
  },
  async signOut() {},
  async list(view) {
    let r: DemoThread[];
    if (view === 'starred') {
      r = threads.filter((t) => t.starred && t.folder !== 'trash');
    } else if (view === 'all') {
      r = threads.filter((t) => t.folder !== 'trash' && t.folder !== 'spam');
    } else {
      r = threads.filter((t) => t.folder === view);
    }
    return r.sort((a, b) => b.date - a.date).map(pub);
  },
  async search(q) {
    const inF = /(?:^|\s)in:(\w+)/.exec(q),
      folder = inF?.[1];
    const rest = q.replace(/(?:^|\s)in:\w+/, '');
    const hits = threads
      .filter((t) => t.folder !== 'trash' && (!folder || t.folder === folder) && matchQuery(t, rest))
      .sort((a, b) => b.date - a.date)
      .map(pub);
    return { threads: hits, partial: false };
  },
  async mailByMid(id) {
    const want = mid(id);
    const t = threads.find((x) => x.folder !== 'trash' && x.messages.some((_, i) => midOf(x.id, i) === want));
    return t ? pub(t) : null;
  },
  async thread(t) {
    const w = window as { __threadFails?: number };
    if (w.__threadFails) {
      w.__threadFails--; // smoke makes an open fail, as a dropped connection does
      throw new Error('Connection not available');
    }
    const x = byId(t.id);
    x.unread = false;
    return x.messages.map((m, i) => ({
      ...m,
      id: `${x.id}.${i}`,
      messageId: midOf(x.id, i),
      subject: x.subject,
      attachments: m.attachments || [],
    }));
  },
  async act(t, action, folder) {
    const x = byId(t.id);
    if (action === 'copy') {
      return pub(x);
    }
    const moves: Partial<Record<Action, string | undefined>> = {
      done: 'done',
      undone: 'inbox',
      trash: 'trash',
      spam: 'spam',
      restore: t.folder,
      move: folder,
    };
    if (action in moves) {
      x.folder = moves[action] as string;
      return pub(x);
    }
    if (action === 'star') {
      x.starred = true;
    }
    if (action === 'unstar') {
      x.starred = false;
    }
    if (action === 'read') {
      x.unread = false;
    }
    if (action === 'unread') {
      x.unread = true;
    }
    return pub(x);
  },
  async send(msg) {
    (window as { __lastSent?: OutMsg }).__lastSent = msg; // smoke reads it
    const [to] = toPeople(msg.to); // a name and its address, as a server reads them: a reply to it goes to the address
    threads.push(
      mk('sent', to || me, msg.subject || '(no subject)', msg.text, 0, {
        files: (msg.files || []).map((f) => [f.name, f.type, f.size || 0]),
      }),
    );
    return { ok: true };
  },
  async attachmentData(_folder, _uid, name) {
    return { name, type: 'application/pdf', data: btoa('demo file') };
  },
  async invite() {
    return { ok: true };
  },
  async folders() {
    return [...folderList];
  },
  async folderCreate(path) {
    const f = { path, name: path.split('/').at(-1) as string };
    folderList.push(f);
    return f;
  },
  async rsvp(inv, ans) {
    const e = inv?.ews && cal.find((x) => x.id === inv.ews);
    if (e) {
      e.response = ({ yes: 'Accept', maybe: 'Tentative', no: 'Decline' } as const)[ans];
    }
    return { via: e ? 'calendar' : 'mail' };
  },
  // a small calendar around today
  async calStatus() {
    return { connected: true, canConnect: false };
  },
  async calRooms() {
    return [
      { name: 'Main building, U356 (Seminar) [24]', address: 'u356@example.edu' },
      { name: 'Main building, U357 (Studio) [8]', address: 'u357@example.edu' },
      { name: 'Dipoli, 0.041 (Lab) [6]', address: 'dipoli041@example.edu' },
    ];
  },
  // U356 is always busy, U357 free but taken on a series; Dipoli's can't be read, so it's left out, as a server does
  async calRoomsFree(addresses, _start, _end, spans) {
    const w = window as { __roomAsks?: number };
    w.__roomAsks = (w.__roomAsks || 0) + 1; // smoke counts the asks
    const known = {
      'u356@example.edu': 'busy',
      'u357@example.edu': spans && spans.length > 1 ? 'busy' : 'free',
    } as const;
    return Object.fromEntries(
      addresses.flatMap((a) => {
        const v = known[a.toLowerCase() as keyof typeof known];
        return v ? [[a.toLowerCase(), v] as const] : [];
      }),
    );
  },
  async calEvents(from, to) {
    // like the real lists: notes come with calDetail; a series' dates have its id as their uid, a single event its own
    return cal
      .filter((e) => e.start < to && e.end > from)
      .map(({ notes: _, ...e }) => ({ ...e, uid: e.series ?? e.id }));
  },
  async calCreate(ev) {
    if (ev.repeat) {
      const sid = `s${++seq}`;
      seriesOf.set(sid, { ...ev, repeat: ev.repeat });
      seriesDates(sid);
      return { id: sid, series: sid };
    }
    const e: DemoEvent = { ...ev, ...mine, id: `c${++seq}`, isMeeting: ev.guests.length > 0 };
    cal.push(e);
    return { id: e.id };
  },
  async calDetail(id) {
    const e = cal.find((x) => x.id === id);
    return e
      ? {
          notes: e.notes || '',
          organizer: e.org || null,
          attendees: [...(e.att || []), ...roomGuest(e.room)],
        }
      : null;
  },
  async calUpdate(id, ev) {
    const e = cal.find((x) => x.id === id);
    if (e) {
      Object.assign(e, { ...kept(e, ev), start: ev.start, end: ev.end });
    }
    return { ok: true };
  },
  async calSeries(id) {
    const m = seriesOf.get(seriesAt(id));
    return m
      ? {
          notes: m.notes ?? '',
          organizer: null,
          attendees: roomGuest(m.room),
          series: {
            title: m.title,
            start: m.start,
            end: m.end,
            allDay: !!m.allDay,
            where: m.where ?? '',
            showAs: m.showAs,
            repeat: m.repeat,
          },
        }
      : null;
  },
  async calUpdateSeries(id, ev) {
    (window as { __seriesUpdate?: unknown }).__seriesUpdate = ev; // smoke reads what was sent
    const sid = seriesAt(id),
      m = seriesOf.get(sid);
    if (m) {
      // the time and rule only with repeat, as the desktop does
      const { start, end, allDay, repeat } = ev;
      Object.assign(m, kept(m, ev), repeat ? { start, end, allDay, repeat } : {});
      seriesDates(sid);
    }
    return { ok: true };
  },
  async calDeleteSeries(id) {
    const sid = seriesAt(id);
    seriesOf.delete(sid);
    seriesDates(sid);
    return { ok: true };
  },
  async calDelete(id) {
    const i = cal.findIndex((x) => x.id === id);
    if (i >= 0) {
      cal.splice(i, 1);
    }
    return { ok: true };
  },
};

// ---------- the notes folder: in memory, with an outside app the smoke can play ----------
const SEED: Record<string, string> = {
  'Welcome.md': '# Welcome\n\nnotes are plain `.md` files. write; it saves.\n\n- see [[Plan Q1]]\n- [ ] ask [[Maya]]\n',
  'work/Plan Q1.md': '# Plan Q1\n\n- ask [[Maya]] about the budget\n- [ ] book a room for the kickoff\n',
  'work/Weekly.md': 'talk to [[Maya]] about [[Plan Q1]].\n',
  'people/Maya.md': 'Maya runs the budget. see [[work/Plan Q1|the plan]] and https://example.org/budget.\n',
  'ideas/Later.md': 'a [[Someday]] note, not made yet.\n\nroom for the kickoff:\n\n![[kickoff room.svg|360]]\n',
  '.trash/Old.md': 'an old note.\n',
};
// the one picture, in its note: a room's plan, drawn in greys both themes show
const ROOM = `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="200" viewBox="0 0 360 200" font-family="sans-serif" font-size="13"><rect width="360" height="200" rx="6" fill="#eceef1"/><path d="M24 24h312v152H24z" fill="#fff"/><path d="M184 176H24V24h312v152H232" fill="none" stroke="#5b6470" stroke-width="4"/><path d="M184 176a48 48 0 0 1 48-48v48" fill="none" stroke="#9aa3ae" stroke-dasharray="4 4"/><rect x="96" y="66" width="150" height="48" rx="8" fill="#c9d3e0"/><g fill="#8796a8"><circle cx="122" cy="50" r="8"/><circle cx="171" cy="50" r="8"/><circle cx="220" cy="50" r="8"/><circle cx="122" cy="130" r="8"/><circle cx="171" cy="130" r="8"/><circle cx="268" cy="90" r="8"/></g><path d="M40 56v68" stroke="#2f6fde" stroke-width="5"/><g fill="#39424e"><text x="52" y="94">screen</text><text x="156" y="95">table</text><text x="244" y="168">door</text></g></svg>`;
/** the demo's folder: its shown name (null: none picked), its notes, its pictures, its folders, and who hears of
 * outside changes */
const shelf = {
  dir: null as string | null,
  files: new Map<string, string | null>(),
  images: new Map<string, { bytes: Uint8Array<ArrayBuffer>; stamp: string }>(),
  dirs: new Set<string>(),
  /** the notes read only (main: a file not UTF-8) */
  locks: new Map<string, NoteLock>(),
  tell: (_: NotesDiff) => {},
};
/** a note as main hands it over: its read-only word with it */
const noteFile = (path: string, text: string | null): NoteFile => {
  const lock = shelf.locks.get(path);
  return lock ? { path, text, lock } : { path, text };
};
const NOTE_NO = (code: string): never => {
  throw new Error(code);
};
/** a path as main checks it (desktop/notes.ts inside), less the symlinks */
const notePath = (p: string, trash = false) =>
  !shelf.dir
    ? NOTE_NO('NO_FOLDER')
    : !p.endsWith('.md') ||
        p.includes('\\') ||
        p.split('/').some((s, i) => !s || s === '..' || (s.startsWith('.') && !(trash && i === 0 && s === '.trash')))
      ? NOTE_NO('BAD_PATH')
      : p;
const imagesNow = (): Images => Object.fromEntries([...shelf.images].map(([p, x]) => [p, x.stamp]));
let stamps = 0;
const putImage = (p: string, bytes: Uint8Array<ArrayBuffer>) => {
  shelf.images.set(p, { bytes, stamp: String(++stamps) });
  dirsOf(p);
};
/** a picture's path as main checks it */
const imagePath = (p: string) => (notePath(`${p}.md`) && PICTURE_FILE.test(p) ? p : NOTE_NO('BAD_PATH'));
const folderOf = (): NotesFolder => ({
  dir: shelf.dir,
  files: [...shelf.files].sort(([a], [b]) => (a < b ? -1 : 1)).map(([path, text]) => noteFile(path, text)),
  dirs: [...shelf.dirs].sort(),
  images: imagesNow(),
});
/** the folders a note's path is in, kept (the trash isn't one) */
const dirsOf = (p: string) => {
  const parts = p.split('/').slice(0, -1);
  parts.forEach((_, i) => {
    if (parts[0] !== '.trash') {
      shelf.dirs.add(parts.slice(0, i + 1).join('/'));
    }
  });
};
const moveLock = (a: string, b: string) => {
  const l = shelf.locks.get(a);
  shelf.locks.delete(a);
  if (l) {
    shelf.locks.set(b, l);
  }
};
const freeName = (p: string, taken: ReadonlyMap<string, unknown> = shelf.files) => {
  const dot = p.lastIndexOf('.');
  let n = 1,
    r = p;
  while (taken.has(r)) {
    r = `${p.slice(0, dot)} ${++n}${p.slice(dot)}`;
  }
  return r;
};
/** a new note at p, or the next free name */
const made = (p: string, text: string): NotesDiff => {
  const r = freeName(notePath(p));
  shelf.files.set(r, text);
  dirsOf(r);
  return { files: [{ path: r, text }], gone: [] };
};
/** a save, as main's write: another app's text that is neither base nor this one kept beside it first */
const put = (p: string, text: string, base: string | null): NotesDiff => {
  const cur = shelf.files.get(notePath(p));
  if (shelf.locks.has(p)) {
    return NOTE_NO(shelf.locks.get(p) as string);
  }
  if (cur === undefined && base !== null) {
    return NOTE_NO('GONE');
  }
  const other = cur != null && cur !== base && cur !== text ? made(`${p.slice(0, -3)} (other copy).md`, cur) : null;
  shelf.files.set(p, text);
  dirsOf(p);
  return { files: [...(other?.files ?? []), { path: p, text }], gone: [] };
};
export const DemoNotes: Notes & {
  outside: {
    put(p: string, t: string | null, lock?: NoteLock): void;
    drop(p: string): void;
    /** a picture put in the folder, or (null) gone from it */
    image(p: string, bytes: Uint8Array<ArrayBuffer> | null): void;
    move(a: string, b: string): void;
  };
} = {
  async open() {
    return folderOf();
  },
  async pick() {
    return DemoNotes.useHome();
  },
  async useHome() {
    if (!shelf.dir) {
      shelf.dir = '~/Notes';
      for (const [p, t] of Object.entries(SEED)) {
        shelf.files.set(p, t);
        dirsOf(p);
      }
      putImage('images/kickoff room.svg', new TextEncoder().encode(ROOM));
    }
    return folderOf();
  },
  async write(p, text, base) {
    return put(p, text, base);
  },
  async create(p, text) {
    return made(p, text);
  },
  async mkdir(p) {
    notePath(`${p}/x.md`);
    dirsOf(`${p}/x.md`);
    return { files: [], gone: [], dirs: [...shelf.dirs].sort() };
  },
  async move(a, b) {
    const text = shelf.files.get(notePath(a, true));
    if (text === undefined) {
      return NOTE_NO('GONE');
    }
    if (shelf.files.has(notePath(b))) {
      return NOTE_NO('TAKEN');
    }
    shelf.files.delete(a);
    shelf.files.set(b, text);
    moveLock(a, b);
    dirsOf(b);
    return { files: [noteFile(b, text)], gone: [a] };
  },
  async trash(p) {
    const text = shelf.files.get(notePath(p));
    if (text === undefined) {
      return NOTE_NO('GONE');
    }
    const r = freeName(`.trash/${p.split('/').at(-1)}`);
    shelf.files.delete(p);
    shelf.files.set(r, text);
    moveLock(p, r);
    return { files: [noteFile(r, text)], gone: [p] };
  },
  async image(p) {
    return shelf.images.get(imagePath(p))?.bytes ?? NOTE_NO('GONE');
  },
  async addImage(p, bytes) {
    const r = freeName(imagePath(p), shelf.images);
    putImage(r, bytes);
    return { path: r, diff: { files: [], gone: [], images: imagesNow(), dirs: [...shelf.dirs].sort() } };
  },
  saveNow(p, text, base) {
    try {
      put(p, text, base);
      return 'ok';
    } catch (e) {
      return (e as Error).message;
    }
  },
  onChange(cb) {
    shelf.tell = cb;
  },
  // another app's changes, as main's watch tells them (the smoke's)
  outside: {
    put(p, raw, lock) {
      const t = raw?.replace(/\r\n?/g, '\n') ?? null; // main hands texts over with \n line ends (desktop/notes.ts lf)
      shelf.files.set(p, t);
      if (lock) {
        shelf.locks.set(p, lock);
      } else {
        shelf.locks.delete(p);
      }
      dirsOf(p);
      shelf.tell({ files: [noteFile(p, t)], gone: [] });
    },
    drop(p) {
      shelf.files.delete(p);
      shelf.locks.delete(p);
      shelf.tell({ files: [], gone: [p] });
    },
    image(p, bytes) {
      if (bytes) {
        putImage(p, bytes);
      } else {
        shelf.images.delete(p);
      }
      shelf.tell({ files: [], gone: [], images: imagesNow() });
    },
    move(a, b) {
      const t = shelf.files.get(a) ?? '';
      shelf.files.delete(a);
      shelf.files.set(b, t);
      moveLock(a, b);
      dirsOf(b);
      shelf.tell({ files: [noteFile(b, t)], gone: [a] });
    },
  },
};
(globalThis as { __notes?: typeof DemoNotes }).__notes = DemoNotes; // the smoke plays another app with it (outside)
