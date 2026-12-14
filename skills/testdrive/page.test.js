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
