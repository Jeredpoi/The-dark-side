const test = require('node:test');
const assert = require('node:assert');
const T = require('../extension/src/color.js');
const NAMES = { white: '#ffffff', black: '#000000', red: '#ff0000' };
T.setNameResolver((n) => NAMES[n] || null);
const L = (c) => T.rgbToLch(T.parseColor(c).rgb);

test('насыщенные фоны не меняются ни на бит', () => {
  for (const c of ['#4a86e8', '#0000ff', '#ff0000', '#ffff00', '#34a853', '#ea9999', 'rgb(26, 115, 232)', 'red']) {
    assert.equal(T.mapColor(c, 'b'), c);
  }
});
test('белое и серое темнеет, тёмное остаётся', () => {
  assert.ok(L(T.mapColor('#fff', 'b'))[0] < 0.25);
  assert.equal(T.mapColor('#000', 'b'), '#000');
  assert.ok(L(T.mapColor('#222', 'b'))[0] < 0.36);
});
test('пастель темнеет, но сохраняет оттенок и не сереет', () => {
  for (const c of ['#cfe2f3', '#f4cccc', '#d9ead3', '#fff2cc']) {
    const [, c0, h0] = L(c), [l1, c1, h1] = L(T.mapColor(c, 'b'));
    assert.ok(l1 < 0.45 && c1 >= c0 * 0.9, `${c}: C ${c0} → ${c1}`);
    assert.ok(Math.abs(h1 - h0) < 0.12, `${c}: hue`);
  }
});
test('синий текст остаётся синим и читаемым', () => {
  const [l, c, h] = L(T.mapColor('#0000ee', 't')), h0 = L('#0000ee')[2];
  assert.ok(l > 0.6 && c > 0.12 && Math.abs(h - h0) < 0.08, [l, c, h, h0].join());
});
test('значения: var, градиенты, url, light-dark', () => {
  const b = (v) => T.mapValue(v, 'b', {}, 'https://a.b/c/d.css');
  assert.equal(b('var(--x, #fff)'), 'var(--tds-b--x, var(--x, ' + T.mapColor('#fff', 'b') + '))');
  assert.equal(b('url(i.png)'), 'url("https://a.b/c/i.png")');
  assert.equal(b('linear-gradient(to right, #4a86e8, red 50%)'), 'linear-gradient(to right, #4a86e8, red 50%)');
  assert.match(T.mapValue('1px solid black', 'l'), /^1px solid light-dark\(black, #[\da-f]{6}\)$/);
  assert.match(b('rgb(255 255 255 / var(--o))'), /^rgb\(\d+ \d+ \d+ \/ var\(--o\)\)$/);
  assert.match(T.mapValue('hsl(var(--fg))', 't'), /^light-dark\(hsl\(var\(--fg\)\), hsl\(var\(--tds-t--fg, var\(--fg\)\)\)\)$/);
});
test('тройки каналов в переменных', () => {
  assert.match(T.mapTriple(T.parseTriple('0 0% 100%'), 'b'), /^[\d.]+ [\d.]+% \d+(\.\d)?%$/);
  assert.match(T.mapTriple(T.parseTriple('255, 255, 255'), 'b'), /^\d+, \d+, \d+$/);
  assert.equal(T.parseTriple('1px 2px 3px'), null);
});
test('запасная зона, альфа в переменной, слепящая пастель', () => {
  assert.match(T.mapTriple(T.parseTriple('0, 0%, 92%, 1'), 'b'), /, 1$/);
  assert.ok(L(T.mapColor('#ffe5a0', 'b'))[0] < 0.45);
  assert.equal(T.mapColor('#00ffff', 'b'), '#00ffff');
});
