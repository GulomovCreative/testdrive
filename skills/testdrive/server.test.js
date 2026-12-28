const { test } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SERVER = path.join(__dirname, 'server.js');
const RUN = '2026-12-11-1200-demo';
const STEPS = { title: 'Demo', summary: 's', scenarios: [{ id: 's1', title: 'A', steps: [{ id: 's1-1', do: 'x', expect: 'y' }] }] };

function makeRun(steps = STEPS) {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'td-')), '.testdrive', RUN);
  fs.mkdirSync(dir, { recursive: true });
  if (steps !== null) fs.writeFileSync(path.join(dir, 'steps.json'), typeof steps === 'string' ? steps : JSON.stringify(steps));
  return dir;
}

const children = new Set();
process.on('exit', () => children.forEach((c) => c.kill())); // a test that fails early must not leave a server running

function run(dir, ...flags) {
  const child = spawn(process.execPath, [SERVER, dir, '--no-open', ...flags]);
  children.add(child);
  let out = '';
  const exited = new Promise((resolve) => child.on('exit', (code) => resolve(code)));
  child.stdout.on('data', (d) => (out += d));
  child.stderr.on('data', (d) => (out += d));
  return { child, exited, output: () => out };
}

// Rejected cleanly: exit 1 with one `testdrive:` line about `what`, and no stack trace.
async function rejected(r, what) {
  assert.equal(await exitedWithin(r), 1, r.output());
  assert.match(r.output(), new RegExp('^testdrive: .*' + what, 'm'));
  assert.doesNotMatch(r.output(), /\n\s+at /, 'stack trace instead of a message');
}

const exitedWithin = (r, ms = 3000) => Promise.race([r.exited, new Promise((res) => setTimeout(() => (r.child.kill(), res('still running')), ms))]);

async function startServer(dir) {
  const r = run(dir);
  const url = await new Promise((resolve, reject) => {
    r.child.stdout.on('data', () => {
      const m = r.output().match(/testdrive: (http:\/\/127\.0\.0\.1:\d+\/)/);
      if (m) resolve(m[1]);
    });
    r.exited.then((code) => reject(new Error(`exited ${code}: ${r.output()}`)));
  });
  return { ...r, url, origin: url.slice(0, -1) };
}

const put = (s, p, body, headers = {}) =>
  fetch(s.url + p, { method: 'PUT', body, headers: { Origin: s.origin, 'X-Testdrive-Run': RUN, ...headers } });

test('serves page, steps and run name', async (t) => {
  const s = await startServer(makeRun());
  t.after(() => s.child.kill());
  const page = await fetch(s.url);
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type'), /text\/html/);
  assert.deepEqual(await (await fetch(s.url + 'steps.json')).json(), STEPS);
  const run = await (await fetch(s.url + 'run')).json();
  assert.equal(run.name, RUN);
  assert.equal(run.title, STEPS.title);
  assert.match(run.project, /^td-/); // the folder that holds .testdrive/
  assert.equal(typeof run.started, 'number');
  assert.deepEqual(await (await fetch(s.url + 'results.json')).json(), {});
});

test('creates .testdrive/.gitignore', async (t) => {
  const dir = makeRun();
  const s = await startServer(dir);
  t.after(() => s.child.kill());
  assert.equal(fs.readFileSync(path.join(dir, '..', '.gitignore'), 'utf8'), '*\n');
});

test('saves draft atomically', async (t) => {
  const dir = makeRun();
  const s = await startServer(dir);
  t.after(() => s.child.kill());
  const body = { finished: false, steps: { 's1-1': { status: 'pass' } } };
  assert.equal((await put(s, 'results.json', JSON.stringify(body))).status, 204);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'results.json'), 'utf8')), body);
});

test('rejects foreign origin', async (t) => {
  const dir = makeRun();
  const s = await startServer(dir);
  t.after(() => s.child.kill());
  const r = await put(s, 'results.json', '{"finished":false}', { Origin: 'http://evil.test' });
  assert.equal(r.status, 403);
  assert.equal(fs.existsSync(path.join(dir, 'results.json')), false);
});

test('rejects other run', async (t) => {
  const s = await startServer(makeRun());
  t.after(() => s.child.kill());
  assert.equal((await put(s, 'results.json', '{}', { 'X-Testdrive-Run': 'other' })).status, 409);
});

test('rejects bad json', async (t) => {
  const s = await startServer(makeRun());
  t.after(() => s.child.kill());
  assert.equal((await put(s, 'results.json', '{')).status, 400);
});

test('uploads media streamed', async (t) => {
  const dir = makeRun();
  const s = await startServer(dir);
  t.after(() => s.child.kill());
  const buf = Buffer.alloc(8 * 1024 * 1024, 7);
  assert.equal((await put(s, 'media/s1-1-1.png', buf)).status, 204);
  assert.equal(fs.statSync(path.join(dir, 'media', 's1-1-1.png')).size, buf.length);
  const back = Buffer.from(await (await fetch(s.url + 'media/s1-1-1.png')).arrayBuffer());
  assert.ok(back.equals(buf));
});

test('finish keeps only the media the results point to', async () => {
  const dir = makeRun();
  const s = await startServer(dir);
  for (const n of ['s1-1-kept.png', 's1-1-removed.png', 'note-kept.png', 'note-removed.png']) assert.equal((await put(s, 'media/' + n, 'png')).status, 204);
  const results = { finished: true, noteMedia: ['media/note-kept.png'], steps: { 's1-1': { status: 'fail', media: ['media/s1-1-kept.png'] } } };
  assert.equal((await put(s, 'results.json', JSON.stringify(results))).status, 204);
  assert.equal(await exitedWithin(s), 0);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'media')).sort(), ['note-kept.png', 's1-1-kept.png']);
});

test('the server deletes nothing on request', async (t) => {
  const dir = makeRun();
  const s = await startServer(dir);
  t.after(() => s.child.kill());
  assert.equal((await put(s, 'media/s1-1-1.png', 'png')).status, 204);
  for (const p of ['media/s1-1-1.png', 'steps.json', 'results.json']) {
    const r = await fetch(s.url + p, { method: 'DELETE', headers: { Origin: s.origin, 'X-Testdrive-Run': RUN } });
    assert.equal(r.status, 404, p);
  }
  assert.equal(fs.existsSync(path.join(dir, 'media', 's1-1-1.png')), true);
});

test('blocks traversal', async (t) => {
  const s = await startServer(makeRun());
  t.after(() => s.child.kill());
  assert.equal((await put(s, 'media/..%2Fx.png', 'x')).status, 400);
  for (const p of ['media/..%2Fsteps.json', 'media/%2e%2e%2fsteps.json']) {
    assert.notEqual((await fetch(s.url + p)).status, 200, p);
  }
});

test('finish exits', async () => {
  const dir = makeRun();
  const s = await startServer(dir);
  assert.equal((await put(s, 'results.json', JSON.stringify({ finished: true, steps: {} }))).status, 204);
  assert.equal(await s.exited, 0);
  assert.ok(s.output().includes('testdrive: finished ' + path.join(dir, 'results.json')));
});

test('fails on missing steps.json', async () => {
  const r = run(makeRun(null));
  assert.equal(await r.exited, 1);
  assert.match(r.output(), /testdrive:/);
});

test('fails on invalid steps.json', async () => {
  await rejected(run(makeRun('{"scenarios": []}')), 'no scenarios');
  await rejected(run(makeRun('{"scenarios": [null]}')), 'scenario 1');
  await rejected(run(makeRun('{"scenarios": [{"title": "a", "steps": [null]}]}')), 'step');
  await rejected(run(makeRun('null')), 'object');
});

test('same port for same run', async () => {
  const dir = makeRun();
  const a = await startServer(dir);
  a.child.kill();
  await a.exited;
  const b = await startServer(dir);
  b.child.kill();
  assert.equal(a.url, b.url);
});

function rawGet(port, p, host) {
  return new Promise((resolve, reject) => {
    require('node:http').get({ host: '127.0.0.1', port, path: p, headers: { Host: host } }, (res) => {
      res.resume();
      resolve(res.statusCode);
    }).on('error', reject);
  });
}

test('rejects scenario without steps', async () => {
  const r = run(makeRun({ title: 't', scenarios: [{ id: 's1', title: 'A' }] }));
  assert.equal(await exitedWithin(r), 1);
  assert.match(r.output(), /testdrive:.*steps/);
});

test('rejects duplicate step ids', async () => {
  const step = { id: 's1-1', do: 'x', expect: 'y' };
  const r = run(makeRun({ title: 't', scenarios: [{ id: 's1', title: 'A', steps: [step, step] }] }));
  assert.equal(await exitedWithin(r), 1);
  assert.match(r.output(), /s1-1/);
});

test('rejects bad step id', async () => {
  await rejected(run(makeRun({ title: 't', scenarios: [{ id: 's1', title: 'A', steps: [{ id: 's 1', do: 'x', expect: 'y' }] }] })), 'bad step id');
});

test('rejects a step url that is not http(s)', async () => {
  const step = { id: 's1-1', do: 'x', expect: 'y', url: 'javascript:alert(1)' };
  await rejected(run(makeRun({ title: 't', scenarios: [{ id: 's1', title: 'A', steps: [step] }] })), 'url');
});

test('rejects foreign Host (DNS rebinding)', async (t) => {
  const s = await startServer(makeRun());
  t.after(() => s.child.kill());
  const port = new URL(s.url).port;
  assert.equal(await rawGet(port, '/steps.json', 'evil.test:' + port), 403);
  assert.equal(await rawGet(port, '/steps.json', '127.0.0.1:' + port), 200);
});

test('works when opened as localhost', async (t) => {
  const s = await startServer(makeRun());
  t.after(() => s.child.kill());
  const port = new URL(s.url).port;
  assert.equal(await rawGet(port, '/steps.json', 'localhost:' + port), 200);
  assert.equal((await put(s, 'results.json', '{}', { Origin: 'http://localhost:' + port })).status, 204);
});

test('writes .gitignore only inside .testdrive', async (t) => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'td-')), 'run');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'steps.json'), JSON.stringify(STEPS));
  const s = await startServer(dir);
  t.after(() => s.child.kill());
  assert.equal(fs.existsSync(path.join(dir, '..', '.gitignore')), false);
});

test('serves prepared files from files/', async (t) => {
  const dir = makeRun({ ...STEPS, prepared: [{ label: 'Excel', file: 'bad-rows.xlsx' }] });
  fs.mkdirSync(path.join(dir, 'files'));
  fs.writeFileSync(path.join(dir, 'files', 'bad-rows.xlsx'), 'xlsx-bytes');
  const s = await startServer(dir);
  t.after(() => s.child.kill());
  fs.writeFileSync(path.join(dir, 'files', 'old.png'), 'png'); // a recheck shows last time's screenshots from files/
  const r = await fetch(s.url + 'files/bad-rows.xlsx');
  assert.equal(r.status, 200);
  assert.equal(await r.text(), 'xlsx-bytes');
  assert.equal(r.headers.get('content-disposition'), 'attachment');
  assert.match(r.headers.get('content-security-policy'), /sandbox/);
  const old = await fetch(s.url + 'files/old.png');
  assert.equal(old.status, 200);
  assert.equal(old.headers.get('content-disposition'), null);
  for (const p of ['files/..%2Fsteps.json', 'files/%2e%2e%2fsteps.json', 'files/.env', 'files/a%2Fb']) {
    assert.equal((await fetch(s.url + p)).status, 400, p);
  }
  assert.equal((await fetch(s.url + 'files/nope.csv')).status, 404);
  // read-only: the page must not overwrite what was prepared
  assert.equal((await put(s, 'files/bad-rows.xlsx', 'evil')).status, 404);
  assert.equal(fs.readFileSync(path.join(dir, 'files', 'bad-rows.xlsx'), 'utf8'), 'xlsx-bytes');
});

test('survives a file it cannot read', async (t) => {
  const dir = makeRun({ ...STEPS, prepared: [{ label: 'Locked', file: 'locked.csv' }] });
  fs.mkdirSync(path.join(dir, 'files'));
  fs.writeFileSync(path.join(dir, 'files', 'locked.csv'), 'x');
  fs.chmodSync(path.join(dir, 'files', 'locked.csv'), 0o000);
  const s = await startServer(dir);
  t.after(() => s.child.kill());
  await fetch(s.url + 'files/locked.csv').then((r) => r.text()).catch(() => {});
  assert.equal((await fetch(s.url + 'steps.json')).status, 200);
});

test('rejects bad prepared entries with a message', async () => {
  const cases = [
    [[{ text: 'no label' }], 'label'],
    [[null], 'label'],
    [{ label: 'not an array' }, 'array'],
    [[{ label: 'x', file: '../steps.json' }], 'plain name'],
    [[{ label: 'x', file: 123 }], 'plain name'],
    [[{ label: 'x', file: 'missing.csv' }], 'missing'],
    [[{ label: 'x', url: 'file:///etc/passwd' }], 'url'],
  ];
  for (const [prepared, what] of cases) await rejected(run(makeRun({ ...STEPS, prepared })), what);
});

const withPrevious = (previous) => ({ ...STEPS, scenarios: [{ id: 's1', title: 'A', steps: [{ id: 's1-1', do: 'x', expect: 'y', previous }] }] });

test('accepts a step with what was seen before', async () => {
  const dir = makeRun(withPrevious({ status: 'fail', comment: '500', media: ['s1-1-old.png'] }));
  fs.mkdirSync(path.join(dir, 'files'));
  fs.writeFileSync(path.join(dir, 'files', 's1-1-old.png'), 'png');
  const r = run(dir, '--check');
  assert.equal(await exitedWithin(r), 0, r.output());
});

test('accepts what the page can have recorded before', async () => {
  for (const previous of [{ status: 'pass' }, { status: 'issue' }, { status: 'fail' }, { status: 'skip' }, { status: 'issue', media: [] }]) {
    const r = run(makeRun(withPrevious(previous)), '--check');
    assert.equal(await exitedWithin(r), 0, JSON.stringify(previous) + r.output());
  }
});

test('a step login needs a user and text fields', async () => {
  const withLogin = (login) => ({ ...STEPS, scenarios: [{ id: 's1', title: 'A', steps: [{ id: 's1-1', do: 'x', expect: 'y', login }] }] });
  const ok = run(makeRun(withLogin({ as: 'Manager', user: 'ann', password: 'p', signOut: 'menu' })), '--check');
  assert.equal(await exitedWithin(ok), 0, ok.output());
  for (const login of [null, 'ann', {}, { user: 1 }, { user: 'ann', password: 5 }, { user: '' }, { user: 'ann', password: '' }, { user: 'ann', signOut: 5 }, { user: 'ann', pass: 'p' }]) await rejected(run(makeRun(withLogin(login))), 'login');
});

test('rejects bad previous entries with a message', async () => {
  const cases = [
    ['fail', 'previous'],
    [{ status: 'broken' }, 'status'],
    [{ status: 'fail', comment: 5 }, 'comment'],
    [{ status: 'fail', media: 'x.png' }, 'media'],
    [{ status: 'fail', media: ['../steps.json'] }, 'plain name'],
    [{ status: 'fail', media: ['gone.png'] }, 'missing'],
  ];
  for (const [previous, what] of cases) await rejected(run(makeRun(withPrevious(previous))), what);
});

test('--check validates steps.json and exits without serving or writing', async () => {
  const dir = makeRun();
  const ok = run(dir, '--check');
  assert.equal(await exitedWithin(ok), 0);
  assert.match(ok.output(), /testdrive: ok, 1 scenarios, 1 steps/);
  assert.equal(fs.existsSync(path.join(dir, '..', '.gitignore')), false, '--check must not write');
  await rejected(run(makeRun({ scenarios: [] }), '--check'), 'no scenarios');
});

test('--check warns when there are more than 25 steps', async () => {
  const many = (n) => ({ ...STEPS, scenarios: [{ id: 's1', title: 'A', steps: Array.from({ length: n }, (_, i) => ({ id: 's1-' + i, do: 'x', expect: 'y' })) }] });
  const over = run(makeRun(many(26)), '--check');
  assert.equal(await exitedWithin(over), 0, over.output());
  assert.match(over.output(), /testdrive: ok, 1 scenarios, 26 steps\ntestdrive: warning: .*25/);
  const fine = run(makeRun(many(25)), '--check');
  assert.equal(await exitedWithin(fine), 0);
  assert.doesNotMatch(fine.output(), /warning/);
});

test('--check warns about an expect with too many things to look at', async () => {
  const step = (id, expect) => ({ id, do: 'Нажмите «Войти»', expect });
  const steps = { title: 'T', scenarios: [{ id: 's1', title: 'A', steps: [
    step('s1-1', '15 строк, в каждой флажок, название и кнопка `Удалить`, сверху `Задача 31`; кнопка `←` недоступна'),
    step('s1-2', 'Открылся `/tasks` (стр. 1, адрес `/tasks`); в заголовке `Всего: 32`; поле пустое'),
    step('s1-3', 'Роли в таблице:\n- `Азиз` — `Администратор`, список серый\n- `Ева` — `Редактор`\nЧерез 0,3 с список готов'),
  ] }] };
  const r = run(makeRun(steps), '--check');
  assert.equal(await exitedWithin(r), 0, r.output());
  assert.match(r.output(), /warning: step s1-1: expect looks like \d+ things/);
  assert.doesNotMatch(r.output(), /step s1-2:/);
  assert.doesNotMatch(r.output(), /step s1-3:/);
});

test('--check warns about a text from inventory.md that no step mentions', async () => {
  const steps = { title: 'T', scenarios: [{ id: 's1', title: 'A', steps: [
    { id: 's1-1', do: 'Выберите `Ноутбуки`', expect: '`Найдено: 3`' },
  ] }] };
  const dir = makeRun(steps);
  fs.writeFileSync(path.join(dir, 'inventory.md'), [
    '- Категории `Ноутбуки`, `Мониторы` → s1-1',
    '- Счётчик `Найдено: N` (search.js:12) → s1-1',
    '- Нет обработки ошибок `fetch(url)` → report: Not handled',
    '- Подсветка через `mark.hit` и `Math.floor` → s1-1',
  ].join('\n'));
  const r = run(dir, '--check');
  assert.equal(await exitedWithin(r), 0, r.output());
  assert.match(r.output(), /inventory\.md quotes `Мониторы`/);
  assert.doesNotMatch(r.output(), /`Ноутбуки`|Найдено|fetch|mark\.hit|Math\.floor/);
});

test('--check warns about facts.md texts no step mentions and quotes that are not in the code', async () => {
  const steps = { title: 'T', prepared: [{ label: 'Клиент', text: '`Ромашка`' }], scenarios: [{ id: 's1', title: 'A', steps: [
    { id: 's1-1', do: 'Введите `Отличная статья`', expect: 'Заголовок `Счёт INV-2026-0008`, `Комментарии (5)`; итог `84,75 сум`; `Отличная статья`' },
    { id: 's1-2', do: 'x', expect: 'Сообщение `Счёт успешно оплачен`, клиент `Ромашка`' },
    { id: 's1-3', do: 'x', expect: 'Видно «Корзина пуста»' },
  ] }] };
  const dir = makeRun(steps);
  const project = path.resolve(dir, '..', '..');
  fs.writeFileSync(path.join(project, 'page.js'), "h1.textContent = `Счёт ${inv.number}`;\nc.textContent = `Комментарии (${n})`;\nconst money = (n) => n + ' сум';\nbox.innerHTML = '<p>Корзина пуста</p>';\n");
  fs.mkdirSync(path.join(project, 'node_modules'));
  fs.writeFileSync(path.join(project, 'node_modules', 'x.js'), "'Счёт успешно оплачен'");
  fs.writeFileSync(path.join(dir, 'facts.md'), [
    '- page.js:4 — texts: `Корзина пуста`',
    '- page.js:5 — texts: `Не больше ${MAX} строк за раз`',
    '- page.js:6 — texts: `Нет доступа`',
    '- page.js:7 — limits: `MAX = 20`',
  ].join('\n'));
  fs.writeFileSync(path.join(dir, 'report.txt'), 'Not settled:\n- page.js:6 — `Нет доступа` не проверить без второй роли\n');
  const r = run(dir, '--check');
  assert.equal(await exitedWithin(r), 0, r.output());
  assert.match(r.output(), /^testdrive: warning: facts\.md: `Не больше \$\{MAX\} строк за раз` \(page\.js:5\) is in the change but no step, inventory line or report line mentions it$/m);
  assert.match(r.output(), /^testdrive: warning: step s1-2: quoted `Счёт успешно оплачен` is not in the code; copy page texts exactly$/m);
  assert.doesNotMatch(r.output(), /Корзина пуста|Нет доступа|MAX = 20|INV-2026|Комментарии|сум`|Отличная|Ромашка|s1-1|s1-3/);
});

test('--check warns about an English quote that is not in the code', async () => {
  const steps = { title: 'T', scenarios: [{ id: 's1', title: 'A', steps: [
    { id: 's1-1', do: 'Open the cart', expect: '`Your cart is empty`; button `Checkout` is disabled' },
    { id: 's1-2', do: 'x', expect: 'Message `Order placed successfully`' },
  ] }] };
  const dir = makeRun(steps);
  fs.writeFileSync(path.join(path.resolve(dir, '..', '..'), 'cart.js'), "box.innerHTML = '<p>Your cart is empty</p><button disabled>Checkout</button>';\n");
  const r = run(dir, '--check');
  assert.equal(await exitedWithin(r), 0, r.output());
  assert.match(r.output(), /^testdrive: warning: step s1-2: quoted `Order placed successfully` is not in the code/m);
  assert.doesNotMatch(r.output(), /s1-1/);
});

test('--check without facts.md and outside a project adds no facts warnings', async () => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'td-')), RUN);
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'steps.json'), JSON.stringify({ title: 'T', scenarios: [{ id: 's1', title: 'A', steps: [{ id: 's1-1', do: 'x', expect: '`Выдуманный текст`' }] }] }));
  const r = run(dir, '--check');
  assert.equal(await exitedWithin(r), 0, r.output());
  assert.doesNotMatch(r.output(), /warning/);
});

test('the shipped fixture passes --check', async () => {
  const r = run(path.join(__dirname, 'fixture'), '--check');
  assert.equal(await exitedWithin(r), 0, r.output());
  assert.match(r.output(), /testdrive: ok, 3 scenarios, 7 steps/);
});

test('ignores saves that arrive after finish', async () => {
  const dir = makeRun();
  const s = await startServer(dir);
  const late = JSON.stringify({ finished: false, steps: { 's1-1': { status: 'fail' } } });
  await Promise.all([put(s, 'results.json', JSON.stringify({ finished: true, steps: {} })), put(s, 'results.json', late).catch(() => {})]);
  await s.exited;
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'results.json'), 'utf8')).finished, true);
});

test('prints only the port it got when the preferred one is taken', async (t) => {
  const dir = makeRun();
  const first = await startServer(dir);
  t.after(() => first.child.kill());
  const second = await startServer(dir); // same run name, same preferred port
  t.after(() => second.child.kill());
  await new Promise((r) => setTimeout(r, 300));
  const urls = second.output().match(/testdrive: http:\/\/127\.0\.0\.1:\d+\//g);
  assert.notEqual(second.url, first.url);
  assert.equal(urls.length, 1, second.output());
  assert.equal((await fetch(second.url + 'run')).status, 200, 'the printed port must be the one the server answers on');
});

test('attachments: screenshots show inline, anything else (a video from an older run too) downloads, none runs as a page', async (t) => {
  const s = await startServer(makeRun());
  t.after(() => s.child.kill());
  const cases = [['x.png', 'image/png', null], ['x.webm', 'application/octet-stream', 'attachment'], ['x.html', 'text/html; charset=utf-8', 'attachment'], ['x.svg', 'application/octet-stream', 'attachment']];
  for (const [name, type, disposition] of cases) {
    assert.equal((await put(s, 'media/' + name, '<script>alert(1)</script>')).status, 204);
    const r = await fetch(s.url + 'media/' + name);
    assert.equal(r.status, 200, name);
    assert.equal(r.headers.get('content-type'), type, name);
    assert.equal(r.headers.get('content-disposition'), disposition, name);
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff', name);
    assert.match(r.headers.get('content-security-policy'), /sandbox/, name);
  }
  assert.match((await fetch(s.url)).headers.get('content-security-policy'), /frame-ancestors chrome-extension:;/);
});

test('refuses a save based on results another copy has replaced, also after a restart', async (t) => {
  const dir = makeRun();
  let s = await startServer(dir);
  t.after(() => s.child.kill());
  const save = (base, data) => put(s, 'results.json', JSON.stringify(data), { 'X-Testdrive-Base': base });
  const first = { updatedAt: 'v1', steps: { 's1-1': { status: 'fail' } } };
  assert.equal((await save('', first)).status, 204);
  const stale = await save('', { updatedAt: 'v2', finished: true, steps: {} });
  assert.equal(stale.status, 412);
  assert.deepEqual(await stale.json(), first); // the page merges its steps into these
  s.child.kill();
  await s.exited;
  s = await startServer(dir);
  assert.equal((await save('', { updatedAt: 'v2', steps: {} })).status, 412);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'results.json'), 'utf8')), first);
  assert.equal((await save('v1', { updatedAt: 'v2', steps: {} })).status, 204);
});

test('fails on a damaged results.json instead of taking it for an empty one', async () => {
  const dir = makeRun();
  fs.writeFileSync(path.join(dir, 'results.json'), '{"steps":');
  await rejected(run(dir), 'cannot read results.json');
  assert.equal(fs.readFileSync(path.join(dir, 'results.json'), 'utf8'), '{"steps":');
});
