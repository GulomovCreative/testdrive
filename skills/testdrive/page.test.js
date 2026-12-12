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

test('expect: dashes that are not list items stay text', () => {
  assert.deepStrictEqual(render('-5 °C\na - b'), ['div:-5 °C', 'div:a - b']);
  assert.deepStrictEqual(render(undefined), []);
});
