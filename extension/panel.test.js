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

// The whole panel.js: `live` maps ports to what /run answers there. The panel is in window 1.
async function wholePanel(live, { tabs = [], groups = [], stored = null, store = new Map(), old = false, refuse = [] } = {}) {
  if (stored) store.set('shown', stored);
  const els = {}, on = {};
  const el = () => ({ contentWindow: {}, hidden: true, value: '', options: [], replaceChildren(...c) { this.options = c; } });
  const document = { documentElement: {}, getElementById: (id) => (els[id] ||= el()), createElement: () => ({}) };
  const fetch = async (url) => {
    const run = live[new URL(url).port];
    if (!run) throw new Error('refused');
    if (url.endsWith('/steps.json')) return { json: async () => ({ scenarios: [{ steps: [{}, { url: run.app }] }] }) };
    return url.endsWith('/run') ? { ok: true, json: async () => run } : { headers: { get: () => OK_CSP } };
  };
  const moves = [];
  const chrome = { windows: { getCurrent: async () => ({ id: 1 }) },
    tabs: {
      query: async (q) => tabs.filter((t) => ['windowId', 'groupId', 'active'].every((k) => q[k] === undefined || t[k] === q[k])),
      onUpdated: { addListener: (fn) => (on.updated = fn) },
      async update(id, p) { moves.push(p.url ? [id, p.url] : ['front', id]); return { id }; },
      async create({ url, windowId }) {
        if (refuse.includes('create')) { refuse.length = 0; throw new Error('Tabs cannot be edited right now'); }
        moves.push(['new', url]);
        tabs.push({ id: 90 + tabs.length, url, windowId });
        return tabs.at(-1);
      },
      async group({ tabIds, createProperties }) {
        const id = groups.length + 1;
        groups.push({ id, ...createProperties });
        for (const t of tabs) if (tabIds.includes(t.id)) t.groupId = id;
        return id;
      },
      remove(ids) {
        moves.push(['closed', ...[ids].flat()]);
        if (refuse.includes('remove')) return new Promise(() => {}); // "Leave site?" was answered with Cancel
        tabs.splice(0, tabs.length, ...tabs.filter((t) => ![ids].flat().includes(t.id)));
        return Promise.resolve();
      },
    },
    tabGroups: old ? undefined : { update: async (id, p) => Object.assign(groups[id - 1], p) } };
  const api = new Function('document', 'navigator', 'fetch', 'chrome', 'addEventListener', 'setInterval', 'localStorage', 'console',
    fs.readFileSync(path.join(__dirname, 'panel.js'), 'utf8') + '\nreturn { scan, loaded };')(document, { language: 'en' }, fetch, chrome, (type, fn) => (on[type] = fn), () => {},
    { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) }, { error() {} });
  const settle = () => new Promise((r) => setTimeout(r, 50));
  await settle();
  const say = async (data, { source = els.frame.contentWindow, origin = 'http://127.0.0.1:4800' } = {}) => { on.message({ data, source, origin }); await settle(); };
  return { ...api, moves, tabs, groups, store, say, settle, src: () => els.frame.src, select: els.runs, labels: () => els.runs.options.map((o) => o.textContent) };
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

const APP = 'http://localhost:3000/';
const shop = (more) => ({ name: 'a', project: 'shop', started: 1, ...more });

test('the tab of a new run goes to the app, once, in a group of the run', async () => {
  const run = { id: 7, windowId: 1, title: 'Cart · testdrive', url: at(4800) };
  const p = await wholePanel({ 4800: shop({ app: APP }) });
  await p.loaded({ ...run, windowId: 2 }); // another window: its tab stays
  assert.deepEqual(p.moves, []);
  await p.loaded(run);
  await p.loaded(run); // opened again on purpose
  assert.deepEqual([p.src(), p.moves, p.groups], [at(4800), [[7, APP]], [{ id: 1, windowId: 1, title: 'shop · a' }]]);
});

test('a resumed run keeps the page its group is on and closes its new tab', async () => {
  const live = { 4800: shop({ app: APP }) }, p = await wholePanel(live);
  await p.say({ testdriveOpen: APP + 'step8' });
  live[4800] = shop({ app: APP, started: 2 });
  const tab = { id: 7, windowId: 1, title: 'a · testdrive', url: at(4800) };
  p.tabs.push(tab);
  await p.loaded(tab);
  assert.deepEqual(p.moves, [['new', APP + 'step8'], ['front', 90], ['closed', 7]]);
});

test('links change the page in the run\'s group, Finish closes the group, other tabs are left alone', async () => {
  const mine = { id: 3, windowId: 1, url: APP, active: true };
  const p = await wholePanel({ 4800: shop() }, { tabs: [mine] });
  p.say({ testdriveOpen: APP + 'x' }); // two quick clicks: one group
  await p.say({ testdriveOpen: APP + 'y' });
  for (const url of ['file:///etc/passwd', 'chrome://settings', 'javascript:alert(1)', undefined]) await p.say({ testdriveOpen: url }); // ignored
  await p.say({ testdriveDone: true }, { source: {} }); // not from the run's page
  await p.say({ testdriveDone: true }, { origin: 'http://127.0.0.1:4801' }); // from the run shown before
  assert.deepEqual([p.moves, p.groups.length], [[['new', APP + 'x'], [91, APP + 'y']], 1]);
  await p.say({ testdriveDone: true });
  assert.deepEqual([p.moves.at(-1), p.tabs], [['closed', 91], [mine]]);
});

test('only this run\'s group is used and closed, all of it: not one with the same title', async () => {
  const tabs = [[1, 1, 1], [2, 1, 2], [3, 1, 3], [4, 1, 3, true], [5, 2, 4]].map(([id, windowId, groupId, active = false]) => ({ id, windowId, groupId, active, url: APP }));
  tabs.push({ id: 6, windowId: 2 });
  const groups = [{ id: 1, title: 'mine' }, { id: 2, title: 'shop · a' }, { id: 3, title: 'renamed by hand' }, { id: 4, title: 'shop · a' }];
  const store = new Map([['groups', JSON.stringify([['http://127.0.0.1:4801 a', 2], ['http://127.0.0.1:4800 a', 3], ['http://127.0.0.1:4800 a', 4]])]]);
  const p = await wholePanel({ 4800: shop() }, { tabs, groups, store });
  await p.say({ testdriveOpen: APP + 'x' }); // the tab of the group that is in front, in this window
  await p.say({ testdriveDone: true }); // also the group moved to another window
  assert.deepEqual(p.moves, [[4, APP + 'x'], ['closed', 3, 4, 5]]);
});

test('closing the group does not close the window with it', async () => {
  const p = await wholePanel({ 4800: shop() }, { tabs: [{ id: 5, windowId: 2 }] });
  await p.say({ testdriveOpen: APP });
  await p.say({ testdriveDone: true });
  assert.deepEqual(p.moves.slice(1), [['new', undefined], ['closed', 91]]);
});

test('a refused tab change or Cancel in "Leave site?" does not stop later links', async () => {
  for (const refuse of [['create'], ['remove']]) {
    const p = await wholePanel({ 4800: shop() }, { tabs: [{ id: 3, windowId: 1 }], refuse });
    await p.say({ testdriveOpen: APP + 'x' });
    await p.say({ testdriveDone: true });
    await p.say({ testdriveOpen: APP + 'y' });
    assert.equal(p.moves.at(-1).at(-1), APP + 'y', refuse[0]);
  }
});

test('an updated extension that was not reloaded still groups, without a name', async () => {
  const p = await wholePanel({ 4800: shop() }, { tabs: [{ id: 3, windowId: 1 }], old: true });
  await p.say({ testdriveOpen: APP + 'x' });
  await p.say({ testdriveOpen: APP + 'y' });
  assert.deepEqual(p.moves, [['new', APP + 'x'], [91, APP + 'y']]);
});

test('a run picked from the list takes its own tab to the app; each run once', async () => {
  const live = { 4800: shop({ app: APP + 'a' }), 4801: { name: 'b', started: 2, app: APP + 'b' } };
  const tabs = [{ id: 7, windowId: 1, title: 'b · testdrive', url: at(4801) }, { id: 8, windowId: 1, title: 'a · testdrive', url: at(4800) }];
  const p = await wholePanel(live, { stored: 'http://127.0.0.1:4800 1', tabs });
  assert.deepEqual([p.src(), p.moves], [at(4800), []]);
  const pick = async (key) => { p.select.value = key; await p.select.onchange(); };
  await pick('http://127.0.0.1:4801 2');
  assert.deepEqual([p.src(), p.moves], [at(4801), [[7, APP + 'b']]]);
  await pick('http://127.0.0.1:4800 1');
  await pick('http://127.0.0.1:4801 2');
  await pick('http://127.0.0.1:4800 1');
  assert.deepEqual(p.moves, [[7, APP + 'b'], [8, APP + 'a']]); // the stub leaves the tabs' addresses as they were
});

test('the tab stays when no step has a web address', async () => {
  for (const app of [undefined, 'file:///etc/passwd']) {
    const p = await wholePanel({ 4800: { name: 'a', started: 1, app } });
    await p.loaded({ id: 7, windowId: 1, title: 'a · testdrive', url: at(4800) });
    assert.deepEqual(p.moves, []);
  }
});
