// show() from panel.js, run against stubs of the frame, the hint and fetch
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const code = fs.readFileSync(path.join(__dirname, 'panel.js'), 'utf8').match(/async function show[\s\S]*?\n}\n/)[0];
const OK_CSP = "default-src 'self'; frame-ancestors chrome-extension:; base-uri 'none'";
function panel({ run = { name: 'demo', started: 1 }, runStatus = 200, csp = () => OK_CSP } = {}) {
  const back = { hidden: true }, frame = { hidden: true }, hint = { hidden: false, textContent: 'none' }, say = (title, text) => { hint.textContent = text; }, fetched = [], server = { run };
  const fetch = async (url) => {
    fetched.push(url);
    return url.endsWith('/run')
      ? { ok: runStatus === 200, json: async () => { if (server.run === 'garbage') throw new Error('not json'); return server.run; } }
      : { headers: { get: () => csp(url) } };
  };
  const show = new Function('frame', 'hint', 'say', 'fetch', 'ru', 'back', 'let calls = 0, applied = 0, shown, current;' + code + 'return show;')(frame, hint, say, fetch, false, back);
  return { show, back, frame, hint, fetched, server };
}
const tab = (title, url = 'http://127.0.0.1:4800/') => ({ title, url });

test('a tab of the app under test is never asked or framed', async () => {
  const p = panel();
  assert.equal(await p.show(tab('My app', 'http://localhost:3000/')), false);
  assert.equal(await p.show({ title: 'Demo · testdrive' }), false); // no url: outside the host permissions
  assert.deepEqual(p.fetched, []);
  assert.equal(p.frame.src, undefined);
});

test('a tab that only looks like testdrive is not framed', async () => {
  for (const opts of [{ runStatus: 404 }, { run: 'garbage' }, { run: { name: 1 } }]) {
    const p = panel(opts);
    assert.equal(await p.show(tab('Notes on testdrive')), false);
    assert.equal(p.frame.hidden, true);
    assert.equal(p.hint.textContent, 'none');
  }
});

test('a run is framed; its tab loading again reloads the panel only for a resumed run', async () => {
  const p = panel();
  assert.equal(await p.show(tab('Demo · testdrive')), true);
  assert.equal(p.frame.src, 'http://127.0.0.1:4800/');
  assert.deepEqual([p.frame.hidden, p.hint.hidden], [false, true]);
  p.frame.src = 'untouched';
  assert.equal(await p.show(tab('Demo · testdrive')), true); // the tab was reloaded: same server
  assert.equal(p.frame.src, 'untouched');
  p.server.run = { name: 'demo', started: 2 }; // resumed: a new server on the same address
  assert.equal(await p.show(tab('Demo · testdrive')), true);
  assert.equal(p.frame.src, 'http://127.0.0.1:4800/');
  await p.show(tab('Other · testdrive', 'http://localhost:4801/'));
  assert.equal(p.frame.src, 'http://localhost:4801/');
});

const OLD_CSP = "default-src 'self'; frame-ancestors 'none'";
test('a server that refuses framing gets a hint', async () => {
  const p = panel({ csp: () => OLD_CSP });
  assert.equal(await p.show(tab('Demo · testdrive')), false);
  assert.equal(p.frame.hidden, true);
  assert.match(p.hint.textContent, /older testdrive/);
});

test('a server that refuses framing gets its hint over a run already shown, and that run comes back when its tab loads', async () => {
  const p = panel({ csp: (url) => (url.includes(':4999') ? OLD_CSP : OK_CSP) });
  await p.show(tab('Demo · testdrive'));
  assert.equal(await p.show(tab('Old · testdrive', 'http://127.0.0.1:4999/')), false);
  assert.equal(p.hint.hidden, false);
  assert.equal(p.frame.hidden, true);
  assert.match(p.hint.textContent, /older testdrive/);
  assert.equal(p.back.hidden, false); // a way back when the run's tab is closed
  p.frame.src = 'untouched'; // the same server: the hidden run must not be reloaded, an upload may be going on
  assert.equal(await p.show(tab('Demo · testdrive')), true);
  assert.deepEqual([p.frame.src, p.frame.hidden, p.hint.hidden], ['untouched', false, true]);
});

test('a slow answer from an old server does not hide a run that loaded after it', async () => {
  let release;
  const held = new Promise((r) => { release = r; });
  const p = panel({ csp: (url) => (url.includes(':4999') ? OLD_CSP : OK_CSP) });
  const old = (async () => { await held; return p.show(tab('Old · testdrive', 'http://127.0.0.1:4999/'), 1); })();
  assert.equal(await p.show(tab('Demo · testdrive'), 2), true);
  release();
  assert.equal(await old, false);
  assert.deepEqual([p.frame.hidden, p.hint.hidden, p.hint.textContent], [false, true, 'none']);
});

test('the startup scan loses to a tab that loaded meanwhile, and passes an old server', async () => {
  const p = panel({ csp: (url) => (url.includes(':4999') ? OLD_CSP : OK_CSP) });
  assert.equal(await p.show(tab('New · testdrive', 'http://127.0.0.1:4802/')), true);
  assert.equal(await p.show(tab('Earlier · testdrive', 'http://127.0.0.1:4801/'), 0), false);
  assert.equal(p.frame.src, 'http://127.0.0.1:4802/');
  const q = panel({ csp: (url) => (url.includes(':4999') ? OLD_CSP : OK_CSP) });
  assert.equal(await q.show(tab('Old · testdrive', 'http://127.0.0.1:4999/'), 0), false);
  assert.equal(await q.show(tab('Demo · testdrive'), 0), true);
  assert.deepEqual([q.frame.src, q.frame.hidden, q.hint.hidden], ['http://127.0.0.1:4800/', false, true]);
});

test('of two tabs loading at once, the later one wins', async () => {
  const p = panel();
  const first = p.show(tab('A · testdrive', 'http://127.0.0.1:4801/'));
  const second = p.show(tab('B · testdrive', 'http://127.0.0.1:4802/'));
  await Promise.all([first, second]);
  assert.equal(p.frame.src, 'http://127.0.0.1:4802/');
});

test('the panel scans every port a run can listen on', () => {
  const server = fs.readFileSync(path.join(__dirname, '../skills/testdrive/server.js'), 'utf8');
  const [, first, spread] = server.match(/return (\d+) \+ \(h % (\d+)\)/);
  const tries = server.match(/const TRIES = (\d+)/)[1];
  const [, panelFirst, panelPorts] = fs.readFileSync(path.join(__dirname, 'panel.js'), 'utf8').match(/FIRST_PORT = (\d+), PORTS = (\d+)/);
  assert.equal(Number(panelFirst), Number(first));
  assert.ok(Number(panelPorts) >= Number(spread) + Number(tries) - 1);
});

test('a link goes to the tab the app is in, and a new tab opens only when there is none', async () => {
  const code = fs.readFileSync(path.join(__dirname, 'panel.js'), 'utf8').match(/let opened;[\s\S]*?\n}\n/)[0];
  const go = (tabs) => {
    const calls = [];
    const chrome = { tabs: { query: async () => tabs, update: async (id, p) => (calls.push([id, p.url]), { id }),
      create: async ({ url }) => (calls.push(['new', url]), tabs.push({ id: 99 }), { id: 99 }) } };
    return { calls, open: new Function('chrome', code + 'return openLink;')(chrome) };
  };
  const app = 'http://localhost:3000/';
  const a = go([{ id: 1, url: app + 'x' }, { id: 2, url: app + 'y', active: true }, { id: 3, url: 'http://127.0.0.1:4800/' }]);
  await a.open(app + 'cart');
  for (const url of ['file:///etc/passwd', 'chrome://settings', 'javascript:alert(1)', undefined]) await a.open(url); // ignored
  const b = go([{ id: 3, url: 'http://127.0.0.1:4800/', active: true }, { id: 1, url: app }]); // the run's own tab is left alone
  await b.open(app + 'cart');
  const c = go([{ id: 5, active: true }]); // an app outside localhost: its address is not visible
  await c.open('https://shop.test/a');
  await c.open('https://shop.test/b');
  assert.deepEqual([a.calls, b.calls, c.calls], [[[2, app + 'cart']], [[1, app + 'cart']], [['new', 'https://shop.test/a'], [99, 'https://shop.test/b']]]);
});

// The whole panel.js: `live` maps ports to what /run answers there
async function wholePanel(live, { tabs = [], stored = null } = {}) {
  const els = {}, on = {}, store = new Map(stored ? [['shown', stored]] : []);
  const el = () => ({ hidden: true, value: '', options: [], replaceChildren(...c) { this.options = c; } });
  const document = { documentElement: {}, getElementById: (id) => (els[id] ||= el()), createElement: () => ({}) };
  const fetch = async (url) => {
    const run = live[new URL(url).port];
    if (!run) throw new Error('refused');
    if (url.endsWith('/steps.json')) return { json: async () => ({ scenarios: [{ steps: [{}, { url: run.app }] }] }) };
    return url.endsWith('/run') ? { ok: true, json: async () => run } : { headers: { get: () => OK_CSP } };
  };
  const moves = [];
  const chrome = { windows: { getCurrent: async () => ({ id: 1 }) }, tabs: { query: async () => tabs, onUpdated: { addListener: (fn) => (on.updated = fn) },
    update: async (id, p) => (moves.push([id, p.url]), { id }), remove: async (id) => moves.push(['closed', id]) } };
  const api = new Function('document', 'navigator', 'fetch', 'chrome', 'addEventListener', 'setInterval', 'localStorage',
    fs.readFileSync(path.join(__dirname, 'panel.js'), 'utf8') + '\nreturn { scan, loaded };')(document, { language: 'en' }, fetch, chrome, () => {}, () => {},
    { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) });
  const settle = () => new Promise((r) => setTimeout(r, 50));
  await settle();
  return { ...api, moves, settle, src: () => els.frame.src, select: els.runs, labels: () => els.runs.options.map((o) => o.textContent) };
}
const at = (port) => `http://127.0.0.1:${port}/`;

test('several live runs: the panel stays on its own and lists them; picking one shows it', async () => {
  const live = { 4800: { name: 'a', title: 'Cart', project: 'shop', started: 1 } };
  const p = await wholePanel(live);
  assert.deepEqual([p.src(), p.select.hidden], [at(4800), true]);
  live[4801] = { name: 'b', title: 'Map', project: 'geo', started: 2 }; // another session, later, with a tab
  await p.loaded({ title: 'Map · testdrive', url: at(4801) });
  assert.deepEqual([p.src(), p.select.hidden, p.labels(), p.select.value], [at(4800), false, ['geo · Map', 'shop · Cart'], 'http://127.0.0.1:4800 1']);
  p.select.value = 'http://127.0.0.1:4801 2';
  await p.select.onchange();
  assert.equal(p.src(), at(4801));
});

test('after Finish the panel moves on only to a later run of the same project', async () => {
  const live = { 4800: { name: 'a', project: 'shop', started: 1 } };
  const p = await wholePanel(live);
  delete live[4800];
  live[4801] = { name: 'b', project: 'geo', started: 2 };
  await p.scan();
  assert.deepEqual([p.src(), p.select.hidden, p.labels()], [at(4800), false, ['shop · a', 'geo · b']]); // still a way to the other one
  live[4802] = { name: 'a-recheck', project: 'shop', started: 3 };
  await p.scan();
  assert.equal(p.src(), at(4802));
});

test('the panel opened again comes back to the run it showed, not to the newest', async () => {
  const live = { 4800: { name: 'a', project: 'shop', started: 1 }, 4801: { name: 'b', project: 'geo', started: 2 } };
  assert.equal((await wholePanel(live, { stored: 'http://127.0.0.1:4800 1' })).src(), at(4800));
  assert.equal((await wholePanel(live, { stored: 'http://127.0.0.1:4800 9' })).src(), at(4801)); // that run is gone
});

test('the tab of a new run goes to the app, once; an app tab already there is used instead', async () => {
  const app = 'http://localhost:3000/cart', live = { 4800: { name: 'a', project: 'shop', started: 1, app } };
  const run = { id: 7, windowId: 1, active: true, title: 'Cart · testdrive', url: at(4800) };
  const p = await wholePanel(live);
  await p.loaded({ ...run, windowId: 2 }); // another window: its tab stays
  assert.deepEqual(p.moves, []);
  await p.loaded(run);
  await p.loaded(run); // opened again on purpose
  assert.deepEqual([p.src(), p.moves], [at(4800), [[7, app]]]);
  const q = await wholePanel(live, { tabs: [run, { id: 3, windowId: 1, url: 'http://localhost:3000/' }] }); // the icon pressed on the run's tab
  assert.deepEqual([q.src(), q.moves], [at(4800), [[3, app], ['closed', 7]]]);
});

test('the tab stays when no step has a web address', async () => {
  for (const app of [undefined, 'file:///etc/passwd']) {
    const p = await wholePanel({ 4800: { name: 'a', started: 1, app } });
    await p.loaded({ id: 7, windowId: 1, title: 'a · testdrive', url: at(4800) });
    assert.deepEqual(p.moves, []);
  }
});
