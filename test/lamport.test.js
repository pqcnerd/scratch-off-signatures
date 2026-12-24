import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import * as L from '../src/lamport.js';

const hex = (s) => createHash('sha256').update(s, 'utf8').digest('hex');
const specimen = L.generateCard({ seed: 'specimen' });
const scratch = (card, ...messages) => {
  const revealed = card.hashes.map(() => [false, false]);
  for (const m of messages) L.messageBits(card.id, m).forEach((bit, pair) => { revealed[pair][bit] = true; });
  return revealed;
};

test('the specimen card is stable (docs and examples quote it)', () => {
  assert.equal(specimen.id, 'FEV3GNV6');
  assert.deepEqual(specimen.secrets[0], ['P53E', '3Y59']);
  assert.deepEqual(specimen.hashes[0], ['5c664', '47340']);
  assert.equal(L.messageBits(specimen.id, 'I owe Bob a beer').join(''), '1101101011011001');
});

test('printed hashes follow the documented string, checked with node:crypto', () => {
  for (let pair = 0; pair < L.PAIRS; pair++) {
    for (const bit of [0, 1]) {
      const pp = String(pair + 1).padStart(2, '0');
      const expected = hex(`lamport-scratch-v1|box|${specimen.id}|${pp}|${bit}|${specimen.secrets[pair][bit]}`).slice(0, 5);
      assert.equal(specimen.hashes[pair][bit], expected);
    }
  }
});

test('message bits are the leading 16 bits of the documented string', () => {
  for (const message of ['I owe Bob a beer', 'x', 'Zoë owes 3 🍺']) {
    const digest = hex(`lamport-scratch-v1|msg|${specimen.id}|${message}`);
    const expected = parseInt(digest.slice(0, 4), 16).toString(2).padStart(16, '0');
    assert.equal(L.messageBits(specimen.id, message).join(''), expected);
  }
});

test('messages are normalised before hashing', () => {
  assert.equal(L.normalizeMessage('  I  owe\tBob\na beer '), 'I owe Bob a beer');
  assert.equal(L.normalizeMessage('I\u2019ll pay \u201Csoon\u201D'), 'I\'ll pay "soon"');
  assert.equal(L.normalizeMessage('ｆｕｌｌ ｗｉｄｔｈ'), 'full width');
  assert.equal(L.normalizeMessage('e\u0301'), '\u00e9');
  assert.deepEqual(L.messageBits('AAAAAAAA', ' I\u2019ll  pay '), L.messageBits('AAAAAAAA', "I'll pay"));
  assert.notDeepEqual(L.messageBits('AAAAAAAA', 'pay'), L.messageBits('AAAAAAAA', 'Pay'), 'case still matters');
});

test('the same message picks different panels on different cards', () => {
  assert.notDeepEqual(L.messageBits('AAAAAAAA', 'hello'), L.messageBits('AAAAAAAB', 'hello'));
});

test('typed codes are forgiving about case and look-alikes, strict about the rest', () => {
  assert.equal(L.normalizeCode(' o1l-i '), '0111');
  assert.equal(L.isValidCode('P53E'), true);
  assert.equal(L.isValidCode('P53'), false);
  assert.equal(L.isValidCode('P53U'), false, 'U is not in the alphabet');
  assert.equal(L.checkBox(specimen, 0, 0, 'p53e'), true);
  assert.equal(L.checkBox(specimen, 0, 1, 'P53E'), false, 'right code, wrong panel');
  assert.equal(L.checkBox(specimen, 1, 0, 'P53E'), false, 'right code, wrong pair');
  assert.equal(L.checkBox(specimen, 0, 0, ''), false);
});

test('fresh cards are random, well formed and self-consistent', () => {
  const a = L.generateCard();
  const b = L.generateCard();
  assert.notEqual(a.id, b.id);
  assert.notDeepEqual(a.secrets, b.secrets);
  assert.match(a.id, /^[0-9A-HJKMNP-TV-Z]{8}$/);
  assert.equal(a.secrets.length, 16);
  for (let pair = 0; pair < 16; pair++) {
    for (const bit of [0, 1]) {
      assert.match(a.secrets[pair][bit], /^[0-9A-HJKMNP-TV-Z]{4}$/);
      assert.match(a.hashes[pair][bit], /^[0-9a-f]{5}$/);
      assert.ok(L.checkBox(a, pair, bit, a.secrets[pair][bit]));
    }
  }
  assert.deepEqual(L.generateCard({ seed: 'x' }), L.generateCard({ seed: 'x' }));
  assert.notDeepEqual(L.generateCard({ seed: 'x' }), L.generateCard({ seed: 'y' }));
});

test('sign then verify, with only the public half', () => {
  const pub = L.publicCard(specimen);
  assert.equal(pub.secrets, undefined);
  const signature = L.sign(specimen, 'I owe Bob a beer');
  const result = L.verify(pub, 'I owe Bob a beer', signature);
  assert.equal(result.valid, true);
  assert.equal(result.pairs.every((p) => p.ok), true);
  assert.throws(() => L.sign(pub, 'anything'), /no secrets/);
});

test('verification rejects other messages, altered and missing codes', () => {
  const signature = L.sign(specimen, 'I owe Bob a beer');
  const other = L.verify(specimen, 'I owe Bob a car', signature);
  assert.equal(other.valid, false);
  const differing = L.messageBits(specimen.id, 'I owe Bob a beer')
    .filter((bit, i) => bit !== L.messageBits(specimen.id, 'I owe Bob a car')[i]).length;
  assert.ok(differing > 0);
  assert.equal(other.pairs.filter((p) => p.otherPanel).length, differing, 'each differing pair shows the other panel');

  const altered = [...signature];
  altered[3] = altered[3] === 'ZZZZ' ? 'YYYY' : 'ZZZZ';
  const bad = L.verify(specimen, 'I owe Bob a beer', altered);
  assert.equal(bad.valid, false);
  assert.deepEqual(bad.pairs.filter((p) => !p.ok).map((p) => p.pair), [3]);

  const missing = [...signature];
  missing[15] = '';
  assert.equal(L.verify(specimen, 'I owe Bob a beer', missing).valid, false);
  assert.equal(L.verify(specimen, 'I owe Bob a beer', []).valid, false);
});

test('the public half survives the trip through a QR link', () => {
  const fragment = L.encodePublic(specimen);
  assert.match(fragment, /^1\.FEV3GNV6\.[A-Za-z0-9_-]{107}$/);
  assert.deepEqual(L.decodePublic(fragment), L.publicCard(specimen));
  assert.deepEqual(L.decodePublic('#' + fragment), L.publicCard(specimen));
  for (let i = 0; i < 20; i++) {
    const card = L.generateCard();
    assert.deepEqual(L.decodePublic(L.encodePublic(card)), L.publicCard(card));
  }
});

test('malformed links are refused with a readable reason', () => {
  const good = L.encodePublic(specimen);
  for (const bad of ['', 'hello', '2.' + good.slice(2), '1.SHORT.' + good.split('.')[2], '1.FEV3GNV6.abc', '1.FEV3GNV6.' + '!'.repeat(107), good + '.extra']) {
    assert.throws(() => L.decodePublic(bad), /Not a card link/, JSON.stringify(bad));
  }
});

test('exposure: one signature leaves 16 bits, a second one fewer, a full reveal none', () => {
  const none = L.exposure(scratch(specimen));
  assert.deepEqual(none, { both: 0, single: 0, none: 16, oddsOneIn: Infinity });
  const once = L.exposure(scratch(specimen, 'I owe Bob a beer'));
  assert.deepEqual(once, { both: 0, single: 16, none: 0, oddsOneIn: 65536 });
  const twice = L.exposure(scratch(specimen, 'I owe Bob a beer', 'I owe Bob a car'));
  assert.equal(twice.both + twice.single, 16);
  assert.ok(twice.both > 0);
  assert.equal(twice.oddsOneIn, 2 ** twice.single);
  assert.equal(L.exposure(specimen.hashes.map(() => [true, true])).oddsOneIn, 1);
});

test('two signatures let anyone sign a third message from what is showing', () => {
  const revealed = scratch(specimen, 'I owe Bob a beer', 'I owe Bob a car');
  const { found } = L.forge(specimen.id, revealed, 'I owe you {n} beers', { limit: 100000, max: 3 });
  assert.equal(found.length, 3);
  for (const message of found) {
    assert.ok(!['I owe Bob a beer', 'I owe Bob a car'].includes(message));
    const bits = L.messageBits(specimen.id, message);
    assert.ok(L.coveredBy(bits, revealed));
    // Build the signature purely from panels the two honest signatures exposed.
    const signature = bits.map((bit, pair) => {
      assert.ok(revealed[pair][bit]);
      return specimen.secrets[pair][bit];
    });
    assert.equal(L.verify(L.publicCard(specimen), message, signature).valid, true);
  }
});

test('forgery search: appends a counter when the template has none, and gives up cleanly', () => {
  const revealed = scratch(specimen, 'I owe Bob a beer', 'I owe Bob a car');
  const { found } = L.forge(specimen.id, revealed, 'Pay Mallory', { limit: 100000 });
  assert.match(found[0], /^Pay Mallory \d+$/);
  const untouched = scratch(specimen, 'I owe Bob a beer');
  untouched[5] = [false, false];
  const result = L.forge(specimen.id, untouched, 'x {n}', { limit: 5000 });
  assert.deepEqual(result.found, []);
  assert.equal(result.tried, 5000);
  assert.equal(result.next, 5001);
});

test('a covered panel can be guessed from its printed hash alone', () => {
  const index = (code) => [...code].reduce((n, c) => n * 32 + L.ALPHABET.indexOf(c), 0);
  const real = specimen.secrets[4][1];
  const at = index(real);
  const guess = L.crackRange(specimen.id, 4, 1, specimen.hashes[4][1], Math.max(0, at - 5000), at + 1);
  assert.ok(guess);
  assert.ok(L.checkBox(L.publicCard(specimen), 4, 1, guess), 'the guess verifies whether or not it is the real code');
  assert.equal(L.crackRange(specimen.id, 4, 1, specimen.hashes[4][1], at, at + 1), real);
  assert.equal(L.crackRange(specimen.id, 4, 1, specimen.hashes[4][1], at + 1, at + 1), null);
});
