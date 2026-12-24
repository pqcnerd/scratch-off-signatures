#!/usr/bin/env node
// Regenerates the specimen artwork in examples/. The specimen card comes from
// a fixed seed, so its secrets are public: never hand it out as a real key.

import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { generateCard, messageBits } from '../src/lamport.js';
import { renderFront, renderBack } from '../src/card.js';

const dir = fileURLToPath(new URL('../examples/', import.meta.url));
mkdirSync(dir, { recursive: true });

const card = generateCard({ seed: 'specimen' });
const scratchedFor = (...messages) => {
  const scratched = card.hashes.map(() => [false, false]);
  for (const m of messages) messageBits(card.id, m).forEach((bit, pair) => { scratched[pair][bit] = true; });
  return scratched;
};

const files = {
  'specimen-print.svg': renderFront(card, { mode: 'print' }),
  'specimen-fresh.svg': renderFront(card, { mode: 'preview' }),
  'specimen-signed.svg': renderFront(card, { mode: 'preview', scratched: scratchedFor('I owe Bob a beer') }),
  'specimen-signed-twice.svg': renderFront(card, { mode: 'preview', scratched: scratchedFor('I owe Bob a beer', 'I owe Bob a car') }),
  'specimen-mask.svg': renderFront(card, { mode: 'mask' }),
  'specimen-back.svg': renderBack(),
};
for (const [name, svg] of Object.entries(files)) writeFileSync(dir + name, svg);
console.log(`Wrote ${Object.keys(files).length} files to examples/ (card ${card.id}).`);
