// A toy-sized Lamport one-time signature, shaped to fit on a scratch card.
//
// A card holds PAIRS pairs of scratch panels. Under every panel is a short
// secret code; next to every panel is the public hash of that code. To sign a
// message you hash it down to PAIRS bits and scratch one panel per pair: the
// top one for a 0 bit, the bottom one for a 1 bit. The full spec, including
// how to check everything with nothing but `sha256sum`, is in docs/SPEC.md.

import { sha256, sha256Hex } from './sha256.js';

export const TAG = 'lamport-scratch-v1';
export const PAIRS = 16;
export const SECRET_LEN = 4; // Crockford base32 characters: 20 bits
export const HASH_LEN = 5; // hex characters: 20 bits
export const CARD_ID_LEN = 8; // Crockford base32 characters: 40 bits
export const SECRET_SPACE = 32 ** SECRET_LEN;

// Crockford base32: no I, L, O or U, so a scratched code is hard to misread.
export const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

const pad2 = (n) => String(n).padStart(2, '0');

/** The exact string whose SHA-256 gives the printed hash of one panel. */
export function boxString(cardId, pair, bit, secret) {
  return `${TAG}|box|${cardId}|${pad2(pair + 1)}|${bit}|${secret}`;
}

/** Printed hash of a panel: the first HASH_LEN hex digits of SHA-256. */
export function boxHash(cardId, pair, bit, secret) {
  return sha256Hex(boxString(cardId, pair, bit, secret)).slice(0, HASH_LEN);
}

/**
 * Messages get typed twice, on different keyboards, so fold away the
 * differences nobody means: Unicode form, curly quotes, runs of whitespace.
 */
export function normalizeMessage(message) {
  return String(message)
    .normalize('NFKC')
    .replace(/[\u2018\u2019\u201A\u201B\u2032]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The exact string whose SHA-256 picks the panels for a message. */
export function messageString(cardId, message) {
  return `${TAG}|msg|${cardId}|${normalizeMessage(message)}`;
}

/** The PAIRS bits a message signs: the leading bits of SHA-256, pair 1 first. */
export function messageBits(cardId, message) {
  const digest = sha256(messageString(cardId, message));
  const bits = new Array(PAIRS);
  for (let i = 0; i < PAIRS; i++) bits[i] = (digest[i >> 3] >> (7 - (i & 7))) & 1;
  return bits;
}

/** Tidy up a typed code: case, separators and the usual Crockford look-alikes. */
export function normalizeCode(code) {
  return String(code)
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
}

export function isValidCode(code) {
  return code.length === SECRET_LEN && [...code].every((c) => ALPHABET.includes(c));
}

export function normalizeCardId(id) {
  return normalizeCode(id);
}

export function formatCardId(id) {
  return `${id.slice(0, 4)}-${id.slice(4)}`;
}

function codeFromNumber(n, length) {
  let s = '';
  for (let i = length - 1; i >= 0; i--) s += ALPHABET[Math.floor(n / 32 ** i) % 32];
  return s;
}

/** Byte source: the system CSPRNG, or a reproducible stream if a seed is given. */
function byteSource(seed) {
  if (seed === undefined || seed === null) {
    return (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));
  }
  let counter = 0;
  let pool = [];
  return (n) => {
    while (pool.length < n) pool.push(...sha256(`${TAG}|seed|${seed}|${counter++}`));
    return Uint8Array.from(pool.splice(0, n));
  };
}

function randomCode(bytes, length) {
  // 5 bits per character; 32 divides 256, so `& 31` is unbiased.
  return [...bytes(length)].map((b) => ALPHABET[b & 31]).join('');
}

/**
 * Deal a fresh card: a card id, a secret under every panel and its public hash.
 * Pass `seed` only for specimens and tests: a seeded card's secrets are public.
 */
export function generateCard({ seed } = {}) {
  const bytes = byteSource(seed);
  const id = randomCode(bytes, CARD_ID_LEN);
  const secrets = [];
  const hashes = [];
  for (let pair = 0; pair < PAIRS; pair++) {
    const s = [randomCode(bytes, SECRET_LEN), randomCode(bytes, SECRET_LEN)];
    secrets.push(s);
    hashes.push([boxHash(id, pair, 0, s[0]), boxHash(id, pair, 1, s[1])]);
  }
  return { id, hashes, secrets };
}

/** The public half of a card: what is printed in plain sight. */
export function publicCard(card) {
  return { id: card.id, hashes: card.hashes.map((h) => [...h]) };
}

/** Does this code hash to the value printed next to the given panel? */
export function checkBox(card, pair, bit, code) {
  const c = normalizeCode(code);
  return isValidCode(c) && boxHash(card.id, pair, bit, c) === card.hashes[pair][bit];
}

/** Sign: the secret under the chosen panel of every pair. Needs the secrets. */
export function sign(card, message) {
  if (!card.secrets) throw new Error('This card has no secrets: only the dealer can sign without scratching.');
  return messageBits(card.id, message).map((bit, pair) => card.secrets[pair][bit]);
}

/**
 * Verify a signature (one code per pair) against the public hashes.
 * A missing code is `''`/null. Per pair, reports whether the code matches the
 * panel the message calls for, and whether it is really the code from the
 * *other* panel (which is what you see when a card signed a different message).
 */
export function verify(card, message, signature) {
  const bits = messageBits(card.id, message);
  const pairs = bits.map((bit, pair) => {
    const code = signature[pair] ? normalizeCode(signature[pair]) : '';
    const ok = code !== '' && checkBox(card, pair, bit, code);
    const otherPanel = !ok && code !== '' && checkBox(card, pair, 1 - bit, code);
    return { pair, bit, code, ok, otherPanel };
  });
  return { valid: pairs.every((p) => p.ok), bits, pairs };
}

// ---- Public key transport (the QR code on the card) ------------------------

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function hexToBase64Url(hex) {
  let bits = '';
  for (const c of hex) bits += parseInt(c, 16).toString(2).padStart(4, '0');
  while (bits.length % 6) bits += '0';
  let out = '';
  for (let i = 0; i < bits.length; i += 6) out += B64[parseInt(bits.slice(i, i + 6), 2)];
  return out;
}

function base64UrlToHex(str, hexLength) {
  let bits = '';
  for (const c of str) {
    const v = B64.indexOf(c);
    if (v < 0) throw new Error('Not a card link: unexpected character in the public key.');
    bits += v.toString(2).padStart(6, '0');
  }
  let hex = '';
  for (let i = 0; i + 4 <= bits.length && hex.length < hexLength; i += 4) {
    hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
  }
  return hex;
}

/** Pack a card's public half into a compact URL fragment: `1.<id>.<hashes>`. */
export function encodePublic(card) {
  return `1.${card.id}.${hexToBase64Url(card.hashes.flat().join(''))}`;
}

/** Inverse of encodePublic. Throws a readable Error on anything malformed. */
export function decodePublic(fragment) {
  const parts = String(fragment).replace(/^#/, '').split('.');
  if (parts.length !== 3 || parts[0] !== '1') throw new Error('Not a card link (expected "1.<card id>.<public key>").');
  const id = normalizeCardId(parts[1]);
  if (id.length !== CARD_ID_LEN || ![...id].every((c) => ALPHABET.includes(c))) {
    throw new Error('Not a card link: bad card id.');
  }
  const hexLength = PAIRS * 2 * HASH_LEN;
  const hex = base64UrlToHex(parts[2], hexLength);
  if (hex.length !== hexLength) throw new Error('Not a card link: the public key is the wrong length.');
  const hashes = [];
  for (let pair = 0; pair < PAIRS; pair++) {
    const at = pair * 2 * HASH_LEN;
    hashes.push([hex.slice(at, at + HASH_LEN), hex.slice(at + HASH_LEN, at + 2 * HASH_LEN)]);
  }
  return { id, hashes };
}

// ---- Why keys are one-time -------------------------------------------------

/**
 * Summarise which panels are exposed. `revealed[pair] = [top, bottom]`
 * (truthy = scratched). A message can be signed from the exposed panels alone
 * when every pair shows the panel its bit needs, so a random message works
 * with probability 2^-single if no pair is untouched, and never otherwise.
 */
export function exposure(revealed) {
  let both = 0, single = 0, none = 0;
  for (const [a, b] of revealed) {
    if (a && b) both++;
    else if (a || b) single++;
    else none++;
  }
  return { both, single, none, oddsOneIn: none > 0 ? Infinity : 2 ** single };
}

/** Can a message with these bits be signed using only the exposed panels? */
export function coveredBy(bits, revealed) {
  return bits.every((bit, pair) => Boolean(revealed[pair][bit]));
}

/**
 * Hunt for messages that the exposed panels already sign. `template` should
 * contain `{n}`, which is replaced by a counter (it is appended if missing).
 * Tries counters in [start, start + limit) and returns up to `max` hits.
 */
export function forge(cardId, revealed, template, { start = 1, limit = 100000, max = 1 } = {}) {
  const tpl = template.includes('{n}') ? template : `${template} {n}`;
  const found = [];
  let n = start;
  for (; n < start + limit && found.length < max; n++) {
    const message = tpl.replace('{n}', String(n));
    if (coveredBy(messageBits(cardId, message), revealed)) found.push(message);
  }
  return { found, tried: n - start, next: n };
}

// ---- Why the sizes are toy sizes -------------------------------------------

/**
 * Brute-force a panel from its printed hash alone, trying secrets numbered
 * [start, end). Returns a code that hashes correctly, or null. It may not be
 * the code under the panel: with 20-bit hashes a second code often fits too,
 * and a verifier cannot tell the difference.
 */
export function crackRange(cardId, pair, bit, hash, start = 0, end = SECRET_SPACE) {
  const prefix = `${TAG}|box|${cardId}|${pad2(pair + 1)}|${bit}|`;
  const input = new TextEncoder().encode(prefix + '0'.repeat(SECRET_LEN));
  const at = input.length - SECRET_LEN;
  const target = parseInt(hash, 16);
  for (let n = start; n < end; n++) {
    for (let i = 0; i < SECRET_LEN; i++) {
      input[at + i] = ALPHABET.charCodeAt((n >>> (5 * (SECRET_LEN - 1 - i))) & 31);
    }
    const d = sha256(input);
    if (((d[0] << 12) | (d[1] << 4) | (d[2] >> 4)) === target) return codeFromNumber(n, SECRET_LEN);
  }
  return null;
}
