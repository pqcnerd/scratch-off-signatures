import test from 'node:test';
import assert from 'node:assert/strict';
import { generateCard, encodePublic, messageBits, PAIRS } from '../src/lamport.js';
import { renderFront, renderBack, renderSheet, frontMarkup, backMarkup, panelRect, CARD, PANEL, PAPERS, DEFAULT_URL } from '../src/card.js';
import { encodeQR, qrPath } from '../src/qr.js';

const card = generateCard({ seed: 'specimen' });
const texts = (svg) => [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]);
const count = (haystack, needle) => haystack.split(needle).length - 1;

test('the print front carries every secret and every hash, once each', () => {
  const all = texts(renderFront(card));
  for (let pair = 0; pair < PAIRS; pair++) {
    for (const bit of [0, 1]) {
      assert.equal(all.filter((t) => t === card.secrets[pair][bit]).length, 1);
      assert.equal(all.filter((t) => t === card.hashes[pair][bit]).length, 1);
    }
  }
  assert.ok(all.includes(card.id));
});

test('the preview of an unscratched card leaks no secret', () => {
  const svg = renderFront(card, { mode: 'preview' });
  const all = texts(svg);
  for (const secret of card.secrets.flat()) assert.ok(!all.includes(secret), `secret ${secret} is in the preview`);
  for (const hash of card.hashes.flat()) assert.ok(all.includes(hash));
  assert.equal(count(svg, 'fill="url(#foil)"'), 32);
});

test('a scratched preview shows exactly the scratched codes', () => {
  const bits = messageBits(card.id, 'I owe Bob a beer');
  const scratched = bits.map((bit) => [bit === 0, bit === 1]);
  const svg = renderFront(card, { mode: 'preview', scratched });
  const all = texts(svg);
  bits.forEach((bit, pair) => {
    assert.ok(all.includes(card.secrets[pair][bit]));
    assert.ok(!all.includes(card.secrets[pair][1 - bit]));
  });
  assert.equal(count(svg, 'fill="url(#foil)"'), 16);
});

test('the mask has the 32 panel shapes and nothing that identifies a card', () => {
  const svg = renderFront(card, { mode: 'mask' });
  assert.equal(count(svg, 'fill="#000"'), 32);
  assert.deepEqual(texts(svg), []);
  assert.equal(svg.replace(/<title>.*?<\/title>/, ''), renderFront(generateCard({ seed: 'another' }), { mode: 'mask' }).replace(/<title>.*?<\/title>/, ''));
});

test('the QR code on the front is the verifier URL plus the public key', () => {
  const custom = 'https://example.org/verify/';
  assert.ok(renderFront(card).includes(qrPath(encodeQR(`${DEFAULT_URL}#${encodePublic(card)}`, { level: 'M' }))));
  assert.ok(renderFront(card, { url: custom }).includes(qrPath(encodeQR(`${custom}#${encodePublic(card)}`, { level: 'M' }))));
});

test('panels stay inside the card and never overlap', () => {
  const rects = [];
  for (let pair = 0; pair < PAIRS; pair++) for (const bit of [0, 1]) rects.push(panelRect(pair, bit));
  for (const r of rects) {
    assert.ok(r.x >= CARD.margin && r.x + PANEL.width <= CARD.width - CARD.margin);
    assert.ok(r.y >= CARD.margin && r.y + PANEL.height <= CARD.height - CARD.margin);
  }
  for (let i = 0; i < rects.length; i++) {
    for (let j = i + 1; j < rects.length; j++) {
      const a = rects[i], b = rects[j];
      const apart = a.x + a.width + 1 <= b.x || b.x + b.width + 1 <= a.x || a.y + a.height + 1 <= b.y || b.y + b.height + 1 <= a.y;
      assert.ok(apart, `panels ${i} and ${j} are closer than 1 mm`);
    }
  }
});

test('the back is card-independent and escapes the URL it prints', () => {
  const svg = renderBack({ url: 'https://example.org/a&b<c>/' });
  assert.ok(svg.includes('example.org/a&amp;b&lt;c&gt;'));
  assert.ok(!svg.includes(card.id));
  assert.ok(texts(renderBack()).some((t) => t.includes('lamport-scratch-v1|box|')));
});

test('documents are sized in millimetres', () => {
  assert.match(renderFront(card), /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="148mm" height="105mm" viewBox="0 0 148 105">/);
  assert.match(renderBack(), /width="148mm" height="105mm"/);
});

test('sheets place four full-size cards on A4 and scaled cards on Letter', () => {
  const front = frontMarkup(card);
  const a4 = renderSheet([front, front, front, front], PAPERS.a4);
  assert.match(a4, /width="297mm" height="210mm"/);
  assert.equal(count(a4, '<g transform='), 4);
  assert.ok(a4.includes('translate(148.75 105) scale(1)'));
  const letter = renderSheet([backMarkup(), backMarkup()], PAPERS.letter);
  assert.match(letter, /width="279.4mm" height="215.9mm"/);
  assert.equal(count(letter, '<g transform='), 2);
  assert.ok(letter.includes('scale(0.944)'));
  assert.equal(count(renderSheet(new Array(9).fill(front), PAPERS.a4), '<g transform='), 4, 'never more than four per sheet');
});
