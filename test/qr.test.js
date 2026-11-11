import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rsRemainder, formatBits, encodeQR, skeleton, zigzag, MASKS, TABLE } from '../src/core/qr.js';

test('Reed-Solomon matches the published "HELLO WORLD" 1-M example', () => {
  const data = [0x20, 0x5b, 0x0b, 0x78, 0xd1, 0x72, 0xdc, 0x4d, 0x43, 0x40, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11];
  assert.deepEqual(rsRemainder(data, 10), [0xc4, 0x23, 0x27, 0x77, 0xeb, 0xd7, 0xe7, 0xe2, 0x5d, 0x17]);
});

test('format information matches the standard table', () => {
  assert.equal(formatBits('M', 0).toString(2).padStart(15, '0'), '101010000010010');
  assert.equal(formatBits('L', 0).toString(2).padStart(15, '0'), '111011111000100');
  assert.equal(formatBits('L', 4).toString(2).padStart(15, '0'), '110011000101111');
  assert.equal(formatBits('M', 5).toString(2).padStart(15, '0'), '100000011001110');
  assert.equal(formatBits('M', 7).toString(2).padStart(15, '0'), '100101010100000');
});

// Independent-path reader: format bits -> unmask -> zigzag -> RS check -> byte-mode parse.
function decode(q) {
  const size = q.size, m = q.modules;
  let fmt = 0;
  const read = [];
  for (let i = 0; i <= 5; i++) read.push(m[i][8]);
  read.push(m[7][8], m[8][8], m[8][7]);
  for (let i = 9; i < 15; i++) read.push(m[8][14 - i]);
  read.forEach((b, i) => { if (b) fmt |= 1 << i; });
  let found = null;
  for (const ecl of ['L', 'M']) for (let mask = 0; mask < 8; mask++) if (formatBits(ecl, mask) === fmt) found = { ecl, mask };
  assert.ok(found, 'format bits readable');
  // second copy must agree
  let fmt2 = 0;
  for (let i = 0; i < 8; i++) if (m[8][size - 1 - i]) fmt2 |= 1 << i;
  for (let i = 8; i < 15; i++) if (m[size - 15 + i][8]) fmt2 |= 1 << i;
  assert.equal(fmt2, fmt);
  assert.equal(m[size - 8][8], true, 'dark module');

  const version = (size - 17) / 4;
  const { fn } = skeleton(version);
  const bits = [];
  zigzag(size, fn, (x, y) => bits.push(m[y][x] !== MASKS[found.mask](x, y)));
  const [nData, nEc] = TABLE[found.ecl][version];
  const bytes = [];
  for (let i = 0; i < (nData + nEc) * 8; i += 8) bytes.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | (b ? 1 : 0), 0));
  const data = bytes.slice(0, nData);
  assert.deepEqual(rsRemainder(data, nEc), bytes.slice(nData), 'EC codewords consistent');
  const stream = data.flatMap((b) => [7, 6, 5, 4, 3, 2, 1, 0].map((k) => (b >> k) & 1));
  const take = (n) => stream.splice(0, n).reduce((a, b) => (a << 1) | b, 0);
  assert.equal(take(4), 0b0100, 'byte mode');
  const len = take(8);
  return new TextDecoder().decode(new Uint8Array(Array.from({ length: len }, () => take(8))));
}

test('round trip: item codes and app URLs decode back exactly', () => {
  for (const text of ['MR-0042', 'http://127.0.0.1:5178/#i=MR-0042', 'https://example-user.github.io/move-out-relay/#i=MR-1234']) {
    const q = encodeQR(text);
    assert.equal(decode(q), text);
  }
});

test('version grows with payload; quiet structure is right', () => {
  assert.equal(encodeQR('MR-0042').version, 1);
  assert.equal(encodeQR('x'.repeat(40)).version, 3);
  assert.equal(encodeQR('x'.repeat(100)).version, 5);
  assert.throws(() => encodeQR('x'.repeat(200)), /too long/);
  const q = encodeQR('MR-0001');
  // finder pattern corners: dark ring, light ring, dark core
  assert.equal(q.modules[0][0], true);
  assert.equal(q.modules[1][1], false);
  assert.equal(q.modules[3][3], true);
  assert.equal(q.modules[q.size - 1][0], true);
});
