import test from 'node:test';
import assert from 'node:assert/strict';
import jsQR from 'jsqr';
import { encodeQR, byteCapacity, qrPath } from '../src/qr.js';

// Rasterise a QR matrix (with quiet zone) and read it back with jsQR, which
// shares no code with our encoder.
function decode(qr, scale = 4, quiet = 4) {
  const side = (qr.size + quiet * 2) * scale;
  const pixels = new Uint8ClampedArray(side * side * 4).fill(255);
  for (let y = 0; y < qr.size; y++) {
    for (let x = 0; x < qr.size; x++) {
      if (!qr.modules[y][x]) continue;
      for (let dy = 0; dy < scale; dy++) {
        for (let dx = 0; dx < scale; dx++) {
          const at = (((y + quiet) * scale + dy) * side + (x + quiet) * scale + dx) * 4;
          pixels[at] = pixels[at + 1] = pixels[at + 2] = 0;
        }
      }
    }
  }
  return jsQR(pixels, side, side);
}

const filler = (n) => {
  let s = 'https://example.org/#';
  for (let i = 0; s.length < n; i++) s += 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'[(i * 7) % 64];
  return s.slice(0, n);
};

test('known byte capacities', () => {
  assert.equal(byteCapacity(1, 'L'), 17);
  assert.equal(byteCapacity(1, 'M'), 14);
  assert.equal(byteCapacity(8, 'L'), 192);
  assert.equal(byteCapacity(9, 'M'), 180);
  assert.equal(byteCapacity(10, 'L'), 271);
  assert.equal(byteCapacity(20, 'M'), 666);
});

for (const level of ['L', 'M']) {
  test(`every version 1-20 at level ${level} decodes to the original text`, () => {
    for (let version = 1; version <= 20; version++) {
      const text = filler(byteCapacity(version, level));
      const qr = encodeQR(text, { level });
      assert.equal(qr.version, version, 'a full payload lands in the expected version');
      assert.equal(qr.size, version * 4 + 17);
      const result = decode(qr);
      assert.ok(result, `version ${version}-${level} was not readable`);
      assert.equal(result.data, text, `version ${version}-${level}`);
    }
  });
}

test('non-ASCII text survives as UTF-8', () => {
  const text = 'Zoë signed ✓';
  assert.equal(decode(encodeQR(text)).data, text);
});

test('rejects text that does not fit, and unknown levels', () => {
  assert.throws(() => encodeQR('x'.repeat(2000)), /too long/);
  assert.throws(() => encodeQR('x', { level: 'H' }), /Unsupported/);
});

test('qrPath draws exactly the dark modules', () => {
  const qr = encodeQR('hello');
  const dark = qr.modules.flat().filter(Boolean).length;
  const drawn = [...qrPath(qr).matchAll(/h(\d+)v1/g)].reduce((sum, m) => sum + Number(m[1]), 0);
  assert.equal(drawn, dark);
});
