const { test } = require('node:test');
const assert = require('node:assert');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const FACTS = path.join(__dirname, 'facts.js');
const { fileFacts, ungroundedQuotes, uncoveredTexts, literalPart, corpusOf } = require('./facts.js');

const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe', env: { ...process.env, GIT_AUTHOR_NAME: 'T', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 'T', GIT_COMMITTER_EMAIL: 't@example.com' } });
const facts = (...args) => execFileSync(process.execPath, [FACTS, ...args], { encoding: 'utf8' });

function repo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'facts-'));
  git(dir, 'init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(dir, 'server.js'), [
    "const menu = [{ label: 'Главная' }];",
    "route('GET', '/', (req, res) => send(res, 200, 'ok'));",
    '',
  ].join('\n'));
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'base');
  // the change: one modified line, new lines in a tracked file, and an untracked file
  fs.writeFileSync(path.join(dir, 'server.js'), [
    "const menu = [{ label: 'Главная' }, { label: 'Корзина' }];",
    "route('GET', '/', (req, res) => send(res, 200, 'ok'));",
    'const MAX_QTY = 10;',
    "route('POST', '/api/cart/items', (req, res) => {",
    "  if (qty < 1 || qty > MAX_QTY) return sendJson(res, 422, { error: 'bad_qty' });",
    "  if (cart.issued) return sendJson(res, 409, { error: 'issued' });",
    '});',
    '',
  ].join('\n'));
  fs.mkdirSync(path.join(dir, 'static'));
  fs.writeFileSync(path.join(dir, 'static', 'cart.js'), [
    "import x from './lib/util.js';",
    "const money = (n) => n.toLocaleString('ru-RU') + ' сум';",
    "const ok = /^\\d+([.,]\\d{1,2})?$/.test(t) ? 'yes' : \"no\";",
    "box.innerHTML = '<p>Корзина пуста</p><button title=\"Очистить корзину\">Очистить</button><input maxlength=\"120\">';",
    'toast(`Промокод ${c.code} снят: сумма меньше 20 000 сум`);',
    "document.querySelector('.cart-row button').disabled = true;",
    "$('summary').hidden = !c.lines.length;",
    "input.value = '';",
    'const discount = Math.floor((subtotal * 10) / 100);',
    'setTimeout(() => el.remove(), 3000);',
    "if (!confirm('Удалить товар?')) return;",
    "const res = await fetch('/api/cart/promo', { method: 'POST' });",
    "localStorage.setItem('cart', '1');",
    "const items = list.slice(0, 15);",
    "const label = c.delivery ? money(c.delivery) : 'Бесплатно';",
    "msg.textContent = ERRORS[c.error] || 'Ошибка';",
    "el.className = 'toast toast-error';",
    '',
  ].join('\n'));
  fs.writeFileSync(path.join(dir, 'package-lock.json'), '{"name": "Не факт из lock файла"}');
  fs.writeFileSync(path.join(dir, 'seed.js'), "db.add({ name: 'Анна Иванова' });\n");
  return dir;
}

test('lists the facts of the uncommitted change by kind, with file:line', () => {
  const dir = repo();
  const out = facts(dir);
  const has = (re) => assert.match(out, re, out);
  has(/^## texts/m);
  has(/- server\.js:1 — texts: `Корзина`/);
  has(/static\/cart\.js:2 — texts: `сум`/);
  has(/texts: `Корзина пуста`/);
  has(/texts: `Очистить корзину`/);
  has(/texts: `Очистить`/);
  has(/texts: `Промокод \$\{c\.code\} снят: сумма меньше 20 000 сум`/);
  has(/texts: `Удалить товар\?`/);
  has(/texts: `Бесплатно`/);
  has(/server\.js:3 — limits: `MAX_QTY = 10`/);
  has(/limits: `<input maxlength="120">`/);
  has(/limits: `\.slice\(0, 15\)`/);
  has(/server\.js:5 — boundaries: `qty < 1`/);
  has(/boundaries: `qty > MAX_QTY`/);
  has(/rounding: `Math\.floor\(\(subtotal \* 10\) \/ 100\)`/);
  has(/rounding: `\.toLocaleString\('ru-RU'\)`/);
  has(/status: `sendJson\(res, 422, \{ error: 'bad_qty' \}\)`/);
  has(/status: `sendJson\(res, 409, \{ error: 'issued' \}\)`/);
  has(/ui: `\$\('summary'\)\.hidden = !c\.lines\.length`/);
  has(/ui: `input\.value = ''`/);
  has(/ui: `setTimeout 3000 ms`/);
  has(/ui: `confirm\('Удалить товар\?'\)`/);
  has(/ui: `fetch POST '\/api\/cart\/promo'`/);
  has(/ui: `localStorage\.setItem\('cart', '1'\)`/);
  has(/branches: `if \(qty < 1 \|\| qty > MAX_QTY\)`/);
  has(/branches: `c\.delivery \? …`/);
  has(/branches: `ERRORS\[c\.error\] \|\| 'Ошибка' \(fallback\)`/);
  has(/routes: `POST \/api\/cart\/items`/);
  // not facts: the unchanged route and text, imports, selectors, class lists, a regex, lock files, seed data
  const texts = out.split('\n').filter((l) => / — texts: /.test(l)).join('\n');
  assert.doesNotMatch(texts, /Главная|util\.js|cart-row|toast|\[\.,\]|yes|lock файла|Анна/, texts);
  assert.doesNotMatch(out, /GET \/|200|lock файла|Анна/, out);
  for (const l of out.split('\n').filter((x) => x.startsWith('- '))) assert.match(l, /^- [\w./-]+:\d+ — \w+: `[^`]*`( \(\+\d+ more\))?$/, l);
});

test('writes facts.md into the run dir', () => {
  const dir = repo();
  const run = path.join(dir, '.testdrive', 'r1');
  const out = facts(dir, run);
  assert.equal(fs.readFileSync(path.join(run, 'facts.md'), 'utf8'), out);
});

test('a folder that is not a git repo gets one line and exit 0', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nogit-'));
  const out = facts(dir);
  assert.match(out, /^testdrive facts: .* is not a git repository; no facts\n$/);
});

test('a repo with no commits: every file counts as added', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'facts-'));
  git(dir, 'init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(dir, 'a.js'), "alert('Готово, всё сохранено');\n");
  git(dir, 'add', '-A');
  assert.match(facts(dir), /a\.js:1 — texts: `Готово, всё сохранено`/);
});

test('odd input does not throw', () => {
  for (const src of ['`unterminated ${', "'", '/* never closed', '<p>', 'if (', '"\\', 'a ? b', '<<<>>>', '\u0000']) {
    assert.doesNotThrow(() => fileFacts('x.js', src, null));
    assert.doesNotThrow(() => fileFacts('x.html', src, null));
  }
});

test('html files: texts between tags, attributes and form routes', () => {
  const f = fileFacts('page.html', '<form method="post" action="/login">\n<label>Пароль</label>\n<input placeholder="Не меньше 8 символов" minlength="8" required>\n</form>', null);
  const by = (k) => f.filter((x) => x.kind === k).map((x) => `${x.line} ${x.text}`);
  assert.deepEqual(by('texts'), ['2 Пароль', '3 Не меньше 8 символов']);
  assert.deepEqual(by('routes'), ['1 form POST /login']);
  assert.deepEqual(by('limits'), ['3 <input minlength="8" required>']);
});

test('literalPart takes the longest piece around ${}', () => {
  assert.equal(literalPart('Не больше ${MAX} строк за раз'), 'строк за раз');
  assert.equal(literalPart('Импортировано: ${n}'), 'Импортировано');
});

test('uncoveredTexts: texts no step, inventory or report line mentions', () => {
  const md = [
    '- a.js:1 — texts: `Корзина пуста`',
    '- a.js:2 — texts: `Промокод ${code} снят: сумма меньше 20 000 сум`',
    '- a.js:3 — texts: `Такого промокода нет`',
    '- a.js:4 — limits: `MAX = 3`',
  ].join('\n');
  const left = uncoveredTexts(md, ['видно «Корзина  пуста»', 'тост `Промокод SALE10 снят: сумма меньше 20 000 сум`']);
  assert.deepEqual(left.map((x) => x.text), ['Такого промокода нет']);
});

test('ungroundedQuotes: exact, dynamic and typed texts pass, invented ones do not', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'corpus-'));
  fs.writeFileSync(path.join(dir, 'page.js'), [
    "title = `Счёт ${inv.number}`", "`Комментарии (${n})`", "money = (n) => n + ' сум'", 'Срок оплаты не раньше сегодняшнего дня',
  ].join('\n'));
  fs.mkdirSync(path.join(dir, 'node_modules'));
  fs.writeFileSync(path.join(dir, 'node_modules', 'x.js'), "'Счёт успешно оплачен'");
  const corpus = corpusOf([dir]);
  const steps = { scenarios: [{ id: 's1', steps: [
    { id: 's1-1', do: 'Введите `Отличная статья`', expect: '`Счёт INV-2026-0008`, `Комментарии (5)`, `84,75 сум`, «Срок оплаты не раньше сегодняшнего дня»' },
    { id: 's1-2', do: 'x', expect: 'появился `Отличная статья` от `ДД.ММ.ГГГГ`; `OK`; `ab`' },
    { id: 's1-3', do: 'x', expect: 'сообщение `Счёт успешно оплачен`' },
  ] }] };
  const extra = steps.scenarios[0].steps.map((s) => s.do).join('\n');
  assert.deepEqual(ungroundedQuotes(steps, corpus, extra), [{ id: 's1-3', text: 'Счёт успешно оплачен' }]);
});

test('ungroundedQuotes works for English page texts too', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'corpus-'));
  fs.writeFileSync(path.join(dir, 'page.js'), "h1.textContent = `Invoice ${inv.number}`;\nmsg.textContent = 'Due date cannot be in the past';\nc.textContent = `Comments (${n})`;\n");
  const corpus = corpusOf([dir]);
  const steps = { scenarios: [{ id: 's1', steps: [
    { id: 's1-1', do: 'Type `Great article`', expect: '`Invoice INV-2026-0008`; `Comments (5)`; `Due date cannot be in the past`; `Great article` dated `DD.MM.YYYY`' },
    { id: 's1-2', do: 'x', expect: 'Address `http://localhost:3000/orders`, file `orders_v2.csv`, message `Invoice paid successfully`' },
  ] }] };
  const extra = steps.scenarios[0].steps.map((s) => s.do).join('\n');
  assert.deepEqual(ungroundedQuotes(steps, corpus, extra), [{ id: 's1-2', text: 'Invoice paid successfully' }]);
});

test('ungroundedQuotes skips texts in a script the code does not have', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'corpus-'));
  fs.writeFileSync(path.join(dir, 'page.js'), "t('cart.empty');\n");
  const steps = { scenarios: [{ id: 's1', steps: [{ id: 's1-1', do: 'x', expect: '`Корзина пуста`' }] }] };
  assert.deepEqual(ungroundedQuotes(steps, corpusOf([dir])), []);
});
