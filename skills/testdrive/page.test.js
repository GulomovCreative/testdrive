// richLines from page.html, run against a minimal DOM stub
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const src = fs.readFileSync(path.join(__dirname, 'page.html'), 'utf8');
const code = src.match(/const LIST_ITEM[\s\S]*?\n}\n/)[0];
const el = (tag, props, ...c) => ({ tag, c, append(...x) { this.c.push(...x); } });
const richLines = new Function('el', 'rich', code + 'return richLines;')(el, (t) => [t]);
const render = (t) => richLines(t).map((n) => n.tag + ':' + n.c.map((x) => (x.c ? x.c.join('') : x)).join('|'));

test('expect: "- " lines form one list, other lines stay separate', () => {
  assert.deepStrictEqual(render('Lead:\r\n- a\n\n- b c\r- \nEnd'), ['div:Lead:', 'ul:a|b c', 'div:- ', 'div:End']);
});

// The paste handler from page.html: where a pasted file goes
const onPaste = (activeId, notesLast, { text = '', field = false } = {}) => {
  const handler = src.match(/addEventListener\('paste', ([\s\S]*?\n\})\);/)[1];
  const calls = [];
  new Function('activeId', 'notesLast', 'upload', 'return ' + handler)(activeId, notesLast, (id, f) => calls.push([id, f]))(
    { clipboardData: { files: ['f'], getData: () => text }, target: { matches: () => field }, preventDefault() {} });
  return calls;
};

test('paste: a file goes to the notes when they were used last, else to the open step', () => {
  assert.deepStrictEqual(onPaste('s1-1', true), [[null, 'f']]);
  assert.deepStrictEqual(onPaste(undefined, true), [[null, 'f']]);
  assert.deepStrictEqual(onPaste('s1-1', false), [['s1-1', 'f']]);
  assert.deepStrictEqual(onPaste(undefined, false), []);
});

test('paste: text copied with a picture of it stays text in a field', () => {
  assert.deepStrictEqual(onPaste('s1-1', false, { text: 'A1\tB1', field: true }), []);
  assert.deepStrictEqual(onPaste('s1-1', false, { text: 'A1\tB1' }), [['s1-1', 'f']]);
});

test('expect: dashes that are not list items stay text', () => {
  assert.deepStrictEqual(render('-5 °C\na - b'), ['div:-5 °C', 'div:a - b']);
  assert.deepStrictEqual(render(undefined), []);
});

test('upload: a video is refused by type or by name, a screenshot goes on', () => {
  const code = src.match(/const isVideo = [\s\S]*?\nconst upload = [^\n]*\n/)[0];
  const sent = [], said = [];
  const upload = new Function('toast', 'T', 'navigator', 'uploadLock', 'sendFile', code + 'return upload;')(
    (kind, text) => said.push(text), { noVideo: 'no video' }, { locks: { request: (key, opts, fn) => fn() } }, () => 'k', (id, f) => sent.push(f.name));
  for (const [name, type] of [['a.webm', 'video/webm'], ['b.MOV', ''], ['c.png', 'image/png'], ['', 'image/png']]) upload('s1-1', { name, type });
  assert.deepStrictEqual([sent, said], [['c.png', ''], ['no video', 'no video']]);
});

// The whole script of page.html on a stub DOM, against the real server. A browser is one localStorage: its copies
// hear of each other's writes through storage events, copies in different browsers share only the server.
const { spawn } = require('node:child_process');
const os = require('node:os');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const take = (re) => src.match(re)[0];

class Node {
  constructor(tag) {
    Object.assign(this, { tag, childNodes: [], dataset: {}, style: {}, attrs: {}, on: {}, className: '', value: '', hidden: false });
    const has = () => new Set(this.className.split(' ').filter(Boolean));
    const save = (set) => { this.className = [...set].join(' '); };
    this.classList = {
      contains: (c) => has().has(c), add: (c) => save(has().add(c)), remove: (c) => { const h = has(); h.delete(c); save(h); },
      toggle: (c, on = !has().has(c)) => (this.classList[on ? 'add' : 'remove'](c), on),
    };
  }
  get children() { return this.childNodes; }
  append(...c) { this.childNodes.push(...c); }
  prepend(...c) { this.childNodes.unshift(...c); }
  replaceChildren(...c) { this.childNodes = c; }
  setAttribute(k, v) { this.attrs[k] = v; }
  addEventListener(type, fn) { this.on[type] = fn; }
  querySelector() { return new Node('x'); }
  scrollIntoView() {} focus() {} remove() {} after() {}
  find(test) { for (const c of this.childNodes) if (c instanceof Node) { const f = test(c) ? c : c.find(test); if (f) return f; } }
}

const STEPS = { title: 'T', scenarios: [{ title: 'S', steps: ['s1', 's2', 's3', 's4'].map((id) => ({ id, do: 'd', expect: 'e' })) }] };
async function startRun(t, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-page-'))) {
  fs.writeFileSync(path.join(dir, 'steps.json'), JSON.stringify(STEPS));
  const child = spawn(process.execPath, [path.join(__dirname, 'server.js'), dir, '--no-open']);
  t.after(() => child.kill());
  const run = { dir, child, exited: new Promise((r) => child.on('exit', r)) };
  run.url = await new Promise((r) => child.stdout.on('data', (d) => { const m = /http\S+/.exec(d); if (m) r(m[0]); }));
  run.disk = () => JSON.parse(fs.readFileSync(path.join(dir, 'results.json'), 'utf8'));
  run.statuses = () => Object.fromEntries(Object.entries(run.disk().steps).map(([k, v]) => [k, v.status]));
  return run;
}

const browser = () => ({ store: new Map(), copies: [], full: false });
async function open(t, b, url, name, steps) {
  const copy = { told: [], closed: false, down: false, puts: 0, toasts: [], gate: null };
  const listeners = {}, ids = {};
  const document = new Node('document');
  Object.assign(document, { documentElement: new Node('html'), body: new Node('body'), activeElement: null,
    getElementById: (id) => (ids[id] ||= new Node(id)), createElement: (tag) => new Node(tag), createElementNS: (ns, tag) => new Node(tag),
    createTextNode: (text) => text, querySelectorAll: () => [],
    querySelector: (q) => (q === '.notes textarea' ? ids.main.find((n) => n.className === 'notes').find((n) => n.tag === 'textarea') : new Node(q)) });
  const localStorage = {
    getItem: (k) => b.store.get(k) ?? null,
    setItem(k, v) {
      if (b.full) throw new Error('QuotaExceededError');
      b.store.set(k, v);
      for (const c of b.copies) if (c !== copy) setTimeout(() => c.closed || c.storage({ key: k, newValue: v }), 1);
    },
  };
  const fetchHere = async (p, o) => {
    if (copy.closed) return new Promise(() => {});
    if (o?.method === 'PUT') { copy.puts++; await copy.gate; }
    if (copy.down) throw new Error('down');
    if (steps && p === 'steps.json') return { ok: true, json: async () => steps };
    return fetch(url + p, o);
  };
  const later = (fn, ms) => { const id = setTimeout(() => copy.closed || fn(), ms); id.unref(); return id; };
  const every = (fn) => { const id = setInterval(() => copy.closed || fn(), 100); id.unref(); return id; };
  const api = new Function('document', 'localStorage', 'fetch', 'setTimeout', 'setInterval', 'addEventListener', 'navigator', 'window', 'requestAnimationFrame', 'said',
    take(/'use strict';\nconst STRINGS[\s\S]*?(?=<\/script>)/).replace('function toast(type, title,', 'function toast(type, title, ...rest) { said.push(type); return showToast(type, title, ...rest); }\nfunction showToast(type, title,') +
    '\nreturn { els, setStatus, setMedia, mediaOf, changed, finish, flush, ready: () => order.length, results: () => results, banner: () => $("banner-text").textContent };')(
    document, localStorage, fetchHere, later, every, (type, fn) => (listeners[type] = fn),
    { language: 'en', locks: { request: async (k, o, fn) => fn({}) } }, { name, scrollTo() {}, parent: { postMessage: (m) => copy.told.push(m) } }, () => {}, copy.toasts);
  Object.assign(copy, api, { storage: (e) => listeners.storage(e), done: () => document.body.classList.contains('finished'),
    comment(id, text) { const f = api.els[id].comment; f.value = text; f.on.input(); },
    note(text) { const f = document.querySelector('.notes textarea'); f.value = text; f.on.input(); },
    attach(id, file) { api.setMedia(id, [...api.mediaOf(id), file]); api.changed(id); } });
  b.copies.push(copy);
  t.after(() => { copy.closed = true; });
  for (let i = 0; i < 100 && !copy.ready(); i++) await sleep(10);
  assert.ok(copy.ready(), 'the page did not load: ' + document.body.textContent);
  return copy;
}
const SAVED = 450; // the save delay and some

test('save: copies in two browsers keep each other\'s steps, notes and files, also on Finish', async (t) => {
  const run = await startRun(t);
  const a = await open(t, browser(), run.url), b = await open(t, browser(), run.url), c = await open(t, browser(), run.url);
  a.setStatus('s1', 'fail'); a.comment('s1', 'from A'); a.attach('s1', 'media/a.png'); a.attach(null, 'media/n.png');
  await sleep(SAVED);
  b.setStatus('s2', 'pass'); b.note('from B');
  await sleep(SAVED);
  c.setStatus('s3', 'skip');
  await c.finish(); await c.finish(); // s4 has no status: the first press asks
  assert.equal(await run.exited, 0);
  const r = run.disk();
  assert.deepStrictEqual([r.finished, r.steps, r.note, r.noteMedia, c.done()], [true,
    { s1: { status: 'fail', comment: 'from A', media: ['media/a.png'] }, s2: { status: 'pass' }, s3: { status: 'skip' } }, 'from B', ['media/n.png'], true]);
});

test('save: the same step changed in two browsers keeps what only one of them touched', async (t) => {
  const run = await startRun(t);
  const a = await open(t, browser(), run.url), b = await open(t, browser(), run.url);
  a.setStatus('s1', 'issue'); a.comment('s1', 'seen by A'); a.attach('s1', 'media/a.png');
  await sleep(SAVED);
  b.setStatus('s1', 'fail'); b.attach('s1', 'media/b.png');
  await sleep(SAVED);
  assert.deepStrictEqual(run.disk().steps.s1, { status: 'fail', comment: 'seen by A', media: ['media/a.png', 'media/b.png'] });
  b.setMedia('s1', ['media/b.png']); b.changed('s1'); // removing the other one's file works too
  await sleep(SAVED);
  assert.deepStrictEqual(run.disk().steps.s1.media, ['media/b.png']);
});

test('sync: a tab, the side panel and another browser lose nothing between them', async (t) => {
  const run = await startRun(t), chrome = browser();
  const tab = await open(t, chrome, run.url), panel = await open(t, chrome, run.url), firefox = await open(t, browser(), run.url);
  firefox.setStatus('s1', 'fail');
  await sleep(SAVED);
  tab.setStatus('s2', 'pass');
  await sleep(SAVED);
  assert.equal(panel.results().steps.s1.status, 'fail'); // the panel hears of it through the tab
  for (let i = 0; i < 5; i++) { panel.comment('s3', 'typing' + i); await sleep(100); if (i === 2) tab.setStatus('s4', 'skip'); }
  await sleep(SAVED);
  assert.deepStrictEqual(run.statuses(), { s1: 'fail', s2: 'pass', s3: undefined, s4: 'skip' });
  assert.equal(run.disk().steps.s3.comment, 'typing4');
  tab.setStatus('s3', 'issue'); // closed before its save: the panel has the mark and saves it with its own
  await sleep(50);
  tab.closed = true;
  panel.setStatus('s2', 'fail');
  await sleep(SAVED);
  assert.deepStrictEqual(run.statuses(), { s1: 'fail', s2: 'fail', s3: 'issue', s4: 'skip' });
});

test('load: edits made while the server was down come back, and only they go over the server\'s', async (t) => {
  const run = await startRun(t), chrome = browser();
  const a = await open(t, chrome, run.url), firefox = await open(t, browser(), run.url);
  a.setStatus('s1', 'pass');
  await sleep(SAVED);
  a.down = true;
  a.setStatus('s2', 'fail');
  await sleep(SAVED);
  assert.match(a.banner(), /unreachable/);
  a.closed = true;
  firefox.setStatus('s1', 'fail'); // later than the edit that waits in the first browser
  await sleep(SAVED);
  await open(t, chrome, run.url);
  await sleep(100);
  assert.deepStrictEqual(run.statuses(), { s1: 'fail', s2: 'fail' });
});

test('finish: pressed during a save it still ends the run; when the server is down it says so', async (t) => {
  const run = await startRun(t);
  const a = await open(t, browser(), run.url);
  for (const id of ['s1', 's2', 's3', 's4']) a.setStatus(id, 'pass');
  a.down = true;
  await a.finish();
  assert.deepStrictEqual([a.done(), a.toasts.at(-1)], [false, 'error']);
  a.down = false;
  let release;
  a.gate = new Promise((r) => (release = r));
  a.flush();
  const finished = a.finish();
  await sleep(20);
  a.setStatus('s2', 'fail'); // as if another copy's edit came in
  release();
  await finished;
  assert.equal(await run.exited, 0);
  assert.deepStrictEqual([a.done(), run.disk().finished, run.statuses().s2], [true, true, 'fail']);
});

test('a step under another account shows its login; sign-out is a link only for a web address', async (t) => {
  const run = await startRun(t);
  const login = (signOut) => ({ as: 'Manager', user: 'ann', password: 'p`w', signOut });
  const withLogins = structuredClone(STEPS);
  ['http://localhost:3000/logout', 'menu, `Exit`', 'javascript:alert(1)'].forEach((s, i) => { withLogins.scenarios[0].steps[i].login = login(s); });
  const page = await open(t, browser(), run.url, undefined, withLogins);
  const box = (id) => page.els[id].root.find((n) => n.className === 'login');
  const codes = (n) => (n instanceof Node ? (n.tag === 'code' ? [n.childNodes[0]] : n.childNodes.flatMap(codes)) : []);
  assert.deepStrictEqual(['s1', 's2', 's3'].map((id) => codes(box(id))), [['ann', 'p`w'], ['ann', 'p`w', 'Exit'], ['ann', 'p`w']]);
  assert.deepStrictEqual(['s1', 's2', 's3'].map((id) => !!box(id).find((n) => n.tag === 'a')), [true, false, false]);
  assert.ok(!box('s4'));
  const says = (n) => (n instanceof Node ? n.childNodes.map(says).join(' ') : String(n));
  assert.match(says(box('s1')), /Manager/);
  assert.equal(box('s1').find((n) => n.tag === 'a').attrs.href, 'http://localhost:3000/logout');
});

test('finish: the other copy in this browser ends too', async (t) => {
  const run = await startRun(t), b = browser();
  const tab = await open(t, b, run.url), panel = await open(t, b, run.url, 'testdrive-tabs');
  for (const id of ['s1', 's2', 's3', 's4']) tab.setStatus(id, 'pass');
  await tab.finish();
  await sleep(50);
  assert.equal(panel.done(), true);
  assert.deepStrictEqual([tab.told, panel.told], [[], [{ testdriveDone: true }]]); // the side panel closes the run's tabs
});

test('save: a full localStorage does not stop saving to the server', async (t) => {
  const run = await startRun(t), b = browser();
  const a = await open(t, b, run.url);
  b.full = true;
  a.setStatus('s1', 'pass'); a.setStatus('s2', 'fail');
  await sleep(SAVED);
  assert.deepStrictEqual(run.statuses(), { s1: 'pass', s2: 'fail' });
});

test('save: a refused save tells why and is repeated', async (t) => {
  const run = await startRun(t);
  const a = await open(t, browser(), run.url), file = path.join(run.dir, 'results.json');
  fs.writeFileSync(file, '{"steps":');
  a.setStatus('s1', 'pass');
  await sleep(SAVED);
  assert.match(a.banner(), /500 cannot read results\.json/);
  assert.equal(fs.readFileSync(file, 'utf8'), '{"steps":'); // not overwritten
  fs.rmSync(file);
  await sleep(200);
  assert.deepStrictEqual(run.statuses(), { s1: 'pass' });
});

test('save: two servers on one run neither loop nor undo each other', async (t) => {
  const one = await startRun(t), two = await startRun(t, one.dir);
  const a = await open(t, browser(), one.url), b = await open(t, browser(), two.url);
  a.setStatus('s1', 'pass');
  await sleep(SAVED);
  b.setStatus('s2', 'fail');
  await sleep(SAVED);
  const before = a.puts;
  a.setStatus('s3', 'skip');
  await sleep(SAVED);
  assert.equal(a.puts - before, 2); // refused once, merged, saved
  assert.deepStrictEqual(one.statuses(), { s1: 'pass', s2: 'fail', s3: 'skip' });
});

test('attachments: an image gets a thumbnail, any other file a download link', () => {
  const code = take(/const isImage = [\s\S]*?thumbIcon\('expand'\)\);\n/);
  const preview = new Function('el', 'T', 'icon', 'thumbIcon', code + 'return preview;')((tag, props) => ({ tag, ...props }), {}, () => {}, () => {});
  for (const type of ['png', 'jpg', 'jpeg', 'gif', 'webp']) assert.equal(preview('media/a.' + type).tag, 'button'); // what server.js sends inline
  for (const f of ['media/s1-1-a.pdf', 'media/a.svg', 'files/old.webm']) assert.deepStrictEqual([preview(f).tag, preview(f).href, preview(f).download], ['a', f, '']);
});
