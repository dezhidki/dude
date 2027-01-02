// @ts-check
// The page talks to the mail engine only through these calls. Plain JavaScript: the sandboxed preload
// can't strip types, so tsc checks it against the Mail contract (web/api.ts) instead.
const { contextBridge, ipcRenderer } = require('electron');
/** @param {string} name @param {...unknown} args */
const call = (name, ...args) => ipcRenderer.invoke('mail', name, ...args);

contextBridge.exposeInMainWorld(
  'mail',
  /** @type {import('../web/api.ts').Mail} */ ({
    accounts: () => call('accounts'),
    signIn: (provider, email) => call('signIn', provider, email),
    signOut: (email) => call('signOut', email),
    keyStatus: () => call('keyStatus'),
    unlock: (pass) => call('unlock', pass),
    keepAs: (store, pass) => call('keepAs', store, pass),
    forgetKeys: () => call('forgetKeys'),
    list: (view) => call('list', view),
    search: (q, exact) => call('search', q, exact),
    searchServer: (q) => call('searchServer', q),
    mailByMid: (id) => call('mailByMid', id),
    indexStatus: () => call('indexStatus'),
    indexRebuild: () => call('indexRebuild'),
    indexSet: (on) => call('indexSet', on),
    indexPeople: (q) => call('indexPeople', q),
    thread: (t, opts) => call('thread', t, opts || {}),
    related: (t, have) =>
      call(
        'related',
        t,
        have.map((m) => ({ uid: m.uid, messageId: m.messageId, inReplyTo: m.inReplyTo, references: m.references })),
      ),
    act: (t, action, folder) => call('act', t, action, folder),
    contacts: () => call('contacts'),
    listCached: (view) => call('listCached', view),
    people: (q) => call('people', q),
    calRooms: () => call('calRooms'),
    calRoomsFree: (a, s, e, sp) => call('calRoomsFree', a, s, e, sp),
    send: (msg) => call('send', msg),
    invite: (ev) => call('invite', ev),
    saveDraft: (msg) => call('saveDraft', msg),
    deleteDraft: (uid, key) => call('deleteDraft', uid, key),
    folders: () => call('folders'),
    folderCreate: (p) => call('folderCreate', p),
    calStatus: () => call('calStatus'),
    calConnect: () => call('calConnect'),
    calEvents: (from, to) => call('calEvents', from, to),
    calCreate: (ev) => call('calCreate', ev),
    calDetail: (id) => call('calDetail', id),
    calUpdate: (id, ev) => call('calUpdate', id, ev),
    calDelete: (id) => call('calDelete', id),
    calSeries: (id) => call('calSeries', id),
    calUpdateSeries: (id, ev) => call('calUpdateSeries', id, ev),
    calDeleteSeries: (id) => call('calDeleteSeries', id),
    rsvp: (inv, answer, fromName) => call('rsvp', inv, answer, fromName),
    meeting: (id) => call('meeting', id),
    attachmentData: (folder, uid, name, index, id) => call('attachmentData', folder, uid, name, index, id),
    attachment: (folder, uid, name, index, mode, id) => call('attachment', folder, uid, name, index, mode, id),
    notify: (n) => call('notify', n),
    setUnread: (n) => call('unread', n),
    onOpen: (cb) => ipcRenderer.on('dude:open', (_, id) => cb(id)),
    onDo: (cb) => ipcRenderer.on('dude:do', (_, what) => cb(what)),
    onAuth: (cb) => ipcRenderer.on('dude:auth', (_, info) => cb(info)),
    onMail: (cb) => ipcRenderer.on('dude:mail', () => cb()),
    pushStatus: () => call('pushStatus'),
    sandboxed: () => call('sandboxed'),
    ai: (req) => call('ai', req),
    aiStop: () => call('aiStop'),
    aiSetup: () => call('aiSetup'),
    aiKey: (key) => call('aiKey', key),
    aiModels: (provider) => call('aiModels', provider),
  }),
);

/** @param {string} name @param {...unknown} args */
const note = (name, ...args) => ipcRenderer.invoke('notes', name, ...args);

// the notes folder (desktop/notes.ts): main keeps its path, so no call here names a folder
contextBridge.exposeInMainWorld(
  'notes',
  /** @type {import('../web/api.ts').Notes} */ ({
    open: () => note('open'),
    pick: () => note('pick'),
    useHome: () => note('useHome'),
    write: (path, text, base) => note('write', path, text, base),
    create: (path, text) => note('create', path, text),
    mkdir: (path) => note('mkdir', path),
    move: (from, to) => note('move', from, to),
    trash: (path) => note('trash', path),
    image: (path) => note('image', path),
    addImage: (path, data) => note('addImage', path, data),
    saveNow: (path, text, base) => ipcRenderer.sendSync('notes-now', path, text, base),
    onChange: (cb) => ipcRenderer.on('dude:notes', (_, d) => cb(d)),
    syncStatus: () => note('syncStatus'),
    syncSet: (url, user, pass) => note('syncSet', url, user, pass),
    syncNow: () => note('syncNow'),
    syncOff: (forget) => note('syncOff', forget),
    noteHistory: (path) => note('noteHistory', path),
    restoreVersion: (path, hash) => note('restoreVersion', path, hash),
    onSync: (cb) => ipcRenderer.on('dude:sync', (_, e) => cb(e)),
  }),
);

/** @param {string} name */
const update = (name) => ipcRenderer.invoke('updates', name);

// a new release (desktop/updates.ts): main keeps what it found, so no call here names an address or a file
contextBridge.exposeInMainWorld(
  'updates',
  /** @type {import('../web/api.ts').Updates} */ ({
    state: () => update('state'),
    check: () => update('check'),
    get: () => update('get'),
    cancel: () => update('cancel'),
    restart: () => update('restart'),
    onProgress: (cb) => ipcRenderer.on('dude:update', (_, p) => cb(p)),
  }),
);

// the looks process's port (desktop/looks.ts) to the page, which colours its boxes there (web/looks.ts)
const page = /** @type {{ postMessage(m: string, origin: string, ports: unknown[]): void }} */ (
  /** @type {unknown} */ (globalThis)
);
ipcRenderer.on('dude:looks', (e) => page.postMessage('dude:looks', '*', e.ports));
