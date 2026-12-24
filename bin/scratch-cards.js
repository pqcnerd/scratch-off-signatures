#!/usr/bin/env node
// Deal a batch of Lamport scratch cards and write print-ready artwork.

import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { generateCard, publicCard, encodePublic } from '../src/lamport.js';
import { frontMarkup, backMarkup, renderFront, renderBack, renderSheet, PAPERS, DEFAULT_URL } from '../src/card.js';

const HELP = `Deal Lamport scratch cards and write print-ready artwork.

Usage: scratch-cards [options]

  -n, --count <n>      how many cards to deal (default 4, one sheet)
  -o, --out <dir>      where to write the files (default ./out)
      --url <url>      verifier page that each card's QR code points to
                       (default ${DEFAULT_URL})
      --paper <size>   a4 or letter (default a4)
      --pdf            also write sheets.pdf, using a local Chrome or Chromium
      --seed <text>    deal the same specimen cards every time; their secrets
                       are public, so never hand these out as real keys
      --keep-secrets   also record the secret codes in cards.json
  -h, --help           show this help

The printed fronts show the secret codes. Cover every panel (stickers, scratch
paint or a print shop's scratch ink; see docs/MAKING.md) before a card leaves
your hands, and delete the output folder when you are done printing.`;

function fail(message) {
  console.error(`scratch-cards: ${message}\nTry "scratch-cards --help".`);
  process.exit(1);
}

let args;
try {
  args = parseArgs({
    options: {
      count: { type: 'string', short: 'n', default: '4' },
      out: { type: 'string', short: 'o', default: 'out' },
      url: { type: 'string', default: DEFAULT_URL },
      paper: { type: 'string', default: 'a4' },
      pdf: { type: 'boolean', default: false },
      seed: { type: 'string' },
      'keep-secrets': { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  }).values;
} catch (error) {
  fail(error.message);
}

if (args.help) {
  console.log(HELP);
  process.exit(0);
}

const count = Number(args.count);
if (!Number.isInteger(count) || count < 1 || count > 1000) fail(`--count must be a whole number from 1 to 1000, got "${args.count}".`);
const paper = PAPERS[args.paper.toLowerCase()];
if (!paper) fail(`--paper must be one of: ${Object.keys(PAPERS).join(', ')}.`);
let url;
try {
  url = new URL(args.url).href;
} catch {
  fail(`--url is not a valid URL: "${args.url}".`);
}

const outDir = resolve(args.out);
const cardsDir = join(outDir, 'cards');
mkdirSync(cardsDir, { recursive: true });
const write = (name, content) => writeFileSync(join(outDir, name), content);

const cards = Array.from({ length: count }, (_, i) =>
  generateCard(args.seed === undefined ? {} : { seed: `${args.seed}/${i + 1}` }));

// Single cards, for print shops and for editing.
for (const card of cards) {
  write(join('cards', `${card.id}-front.svg`), renderFront(card, { url, mode: 'print' }));
  write(join('cards', `${card.id}-preview.svg`), renderFront(card, { url, mode: 'preview' }));
}
write('back.svg', renderBack({ url }));
write('mask.svg', renderFront(cards[0], { url, mode: 'mask' }));

// Imposed sheets, four cards each.
const back = backMarkup({ url });
const backSheet = renderSheet([back, back, back, back], paper, 'Card backs');
const maskOne = frontMarkup(cards[0], { url, mode: 'mask' });
write('sheet-back.svg', backSheet);
write('sheet-mask.svg', renderSheet([maskOne, maskOne, maskOne, maskOne], paper, 'Scratch panel mask'));
const frontSheets = [];
for (let i = 0; i < cards.length; i += 4) {
  const sheet = renderSheet(cards.slice(i, i + 4).map((c) => frontMarkup(c, { url, mode: 'print' })), paper, `Card fronts, sheet ${i / 4 + 1}`);
  frontSheets.push(sheet);
  write(`sheet-front-${String(i / 4 + 1).padStart(2, '0')}.svg`, sheet);
}

const pages = frontSheets.flatMap((front) => [front, backSheet]);
write('sheets.html', `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<title>Lamport scratch cards: ${count} card${count === 1 ? '' : 's'} on ${paper.label}</title>
<style>
  @page { size: ${paper.width}mm ${paper.height}mm; margin: 0; }
  html, body { margin: 0; padding: 0; }
  svg { display: block; width: ${paper.width}mm; height: ${paper.height}mm; break-after: page; }
  .note { font: 15px/1.5 system-ui, sans-serif; max-width: 60em; margin: 1.5em auto; padding: 0 1em; }
  @media screen { body { background: #8a8d93; } svg { margin: 6mm auto; box-shadow: 0 1mm 4mm #0006; } .note { color: #fff; } }
  @media print { .note { display: none; } }
</style>
<p class="note">Print on ${paper.label}, landscape, at 100% scale ("actual size"), double-sided, flipping on the
<b>short</b> edge. Odd pages are card fronts, even pages are backs. The fronts show every secret code: cover the
panels before anyone else sees them.</p>
${pages.join('')}</html>
`);

write('cards.json', JSON.stringify(cards.map((card) => ({
  ...publicCard(card),
  link: `${url}#${encodePublic(card)}`,
  ...(args['keep-secrets'] ? { secrets: card.secrets } : {}),
})), null, 2) + '\n');

console.log(`Dealt ${count} card${count === 1 ? '' : 's'} (${cards.slice(0, 4).map((c) => c.id).join(', ')}${count > 4 ? ', ...' : ''}).`);
console.log(`Wrote ${outDir}`);
console.log(`  sheets.html        open and print: ${frontSheets.length} sheet${frontSheets.length === 1 ? '' : 's'} of ${paper.label}, fronts and backs`);
console.log('  sheet-mask.svg     where the scratch-off layer goes');
console.log('  cards/             each card on its own, as printed and as it looks finished');
console.log('  cards.json         the public keys' + (args['keep-secrets'] ? ' AND THE SECRETS' : ''));
if (args.seed !== undefined) console.log('These are seeded specimen cards: anyone who knows the seed knows their secrets.');

if (args.pdf) {
  const candidates = [
    process.env.CHROME_PATH, 'chromium', 'chromium-browser', 'google-chrome', 'google-chrome-stable',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
  ].filter(Boolean);
  const pdfPath = join(outDir, 'sheets.pdf');
  const source = pathToFileURL(join(outDir, 'sheets.html')).href;
  let made = false;
  for (const chrome of candidates) {
    const run = spawnSync(chrome, ['--headless', '--disable-gpu', '--no-pdf-header-footer', `--print-to-pdf=${pdfPath}`, source], { stdio: 'ignore' });
    if (!run.error && run.status === 0 && existsSync(pdfPath)) {
      made = true;
      break;
    }
  }
  if (made) {
    console.log('  sheets.pdf         the same sheets as a PDF');
  } else {
    console.error('Could not make sheets.pdf: no working Chrome or Chromium was found (set CHROME_PATH to point at one).');
    console.error('The other files are complete; open sheets.html in any browser and print to PDF from there.');
    process.exitCode = 1;
  }
}
