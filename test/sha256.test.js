import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { sha256, sha256Hex, toHex } from '../src/sha256.js';

const reference = (input) => createHash('sha256').update(input).digest('hex');

test('matches the FIPS 180-4 example vectors', () => {
  assert.equal(sha256Hex(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  assert.equal(sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.equal(
    sha256Hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'),
    '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
  );
});

test('matches node:crypto at every length around the block boundaries', () => {
  for (let len = 0; len <= 200; len++) {
    const data = randomBytes(len);
    assert.equal(toHex(sha256(data)), reference(data), `length ${len}`);
  }
});

test('hashes strings as UTF-8', () => {
  const s = 'I owe Zoë 3 beers 🍺';
  assert.equal(sha256Hex(s), reference(Buffer.from(s, 'utf8')));
});
