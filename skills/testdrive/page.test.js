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

// The storage listener from page.html: what a copy of the run does when another copy saves
const onStorage = (state, e) => {
  const handler = src.match(/addEventListener\('storage', ([\s\S]*?\n\})\);/)[1];
  const writes = [], done = [];
  const field = (value) => ({ get value() { return value; }, set value(v) { writes.push(v); value = v; } });
  const els = { a: { comment: field('kept') }, b: { comment: field('stale') } };
  const notes = field('old note');
  const document = { body: { classList: { contains: () => !!state.finished } }, querySelector: () => notes };
  const results = new Function('order', 'els', 'results', 'storeKey', 'document', 'paintStep', 'paintMedia', 'paintHeader', 'showDone',
    'const handler = ' + handler + '; handler(arguments[9]); return results;')(
    ['a', 'b'], els, state.results, () => 'testdrive:run', document, () => {}, () => {}, () => {}, () => done.push(1), e);
  return { results, writes, done: done.length, comments: [els.a.comment.value, els.b.comment.value, notes.value] };
};
const saved = (r) => ({ key: 'testdrive:run', newValue: JSON.stringify(r) });

test('sync: another copy\'s save is taken, and a field with the same text is left alone', () => {
  const r = onStorage({ results: { steps: {} } }, saved({ steps: { a: { status: 'pass', comment: 'kept' } }, note: 'new note' }));
  assert.equal(r.results.steps.a.status, 'pass');
  assert.deepStrictEqual(r.comments, ['kept', '', 'new note']); // b is missing from the save: its field is cleared
  assert.deepStrictEqual(r.writes, ['', 'new note']); // a was not written, so its caret stays
  assert.equal(r.done, 0);
});

test('sync: a save of another run, or one arriving after Finish, changes nothing', () => {
  const mine = { steps: { a: { status: 'fail' } } };
  assert.equal(onStorage({ results: mine }, { key: 'testdrive:other', newValue: '{"steps":{}}' }).results, mine);
  assert.equal(onStorage({ results: mine }, { key: 'testdrive:run', newValue: null }).results, mine);
  assert.equal(onStorage({ results: mine, finished: true }, saved({ steps: {} })).results, mine);
});

test('sync: Finish in another copy ends this one too', () => {
  assert.equal(onStorage({ results: { steps: {} } }, saved({ finished: true })).done, 1);
});

test('upload: a video is refused by type or by name, a screenshot goes on', () => {
  const code = src.match(/const isVideo = [\s\S]*?\nconst upload = [^\n]*\n/)[0];
  const sent = [], said = [];
  const upload = new Function('toast', 'T', 'navigator', 'uploadLock', 'sendFile', code + 'return upload;')(
    (kind, text) => said.push(text), { noVideo: 'no video' }, { locks: { request: (key, opts, fn) => fn() } }, () => 'k', (id, f) => sent.push(f.name));
  for (const [name, type] of [['a.webm', 'video/webm'], ['b.MOV', ''], ['c.png', 'image/png'], ['', 'image/png']]) upload('s1-1', { name, type });
  assert.deepStrictEqual([sent, said], [['c.png', ''], ['no video', 'no video']]);
});
