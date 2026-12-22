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
  const show = new Function('frame', 'hint', 'say', 'fetch', 'ru', 'back', 'let calls = 0, applied = 0, shown;' + code + 'return show;')(frame, hint, say, fetch, false, back);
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
