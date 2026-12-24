// Card artwork as SVG. Everything is drawn in millimetres on an A6 landscape
// card (148 x 105 mm), so four cards tile an A4 sheet exactly.
//
// The front can be rendered in three modes:
//   print   - public artwork plus the secret codes, ready to be covered
//   preview - the finished card with its scratch panels (optionally some scratched)
//   mask    - only the panel shapes, for a stencil or a scratch-ink plate

import { PAIRS, encodePublic } from './lamport.js';
import { encodeQR, qrPath } from './qr.js';

export const CARD = { width: 148, height: 105, margin: 6 };
export const PANEL = { width: 13, height: 6.5 };
export const DEFAULT_URL = 'https://pqcnerd.github.io/scratch-off-signatures/';

const INK = '#15171c';
const ACCENT = '#d9381e';
const MUTED = '#5b606b';
const TINT = '#eceef2';
const SANS = "'Helvetica Neue',Helvetica,Arial,'Liberation Sans','DejaVu Sans',sans-serif";
const MONO = "'DejaVu Sans Mono','Liberation Mono',Menlo,Consolas,'Courier New',monospace";

const COLUMNS = 8;
const GRID = { top: 38.5, rowPitch: 27.5, cell: (CARD.width - 2 * CARD.margin) / COLUMNS };

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const num = (n) => String(Math.round(n * 1000) / 1000);

function text(x, y, content, { size, family = SANS, weight = 400, fill = INK, anchor = 'start', spacing = 0 } = {}) {
  const attrs = [
    `x="${num(x)}"`, `y="${num(y)}"`, `font-family="${family}"`, `font-size="${num(size)}"`,
    `font-weight="${weight}"`, `fill="${fill}"`,
  ];
  if (anchor !== 'start') attrs.push(`text-anchor="${anchor}"`);
  if (spacing) attrs.push(`letter-spacing="${num(spacing)}"`);
  return `<text ${attrs.join(' ')}>${esc(content)}</text>`;
}

/** Greedy word wrap using an average glyph width; good enough for body copy. */
function wrap(content, width, size, emPerChar = 0.47) {
  const limit = Math.floor(width / (size * emPerChar));
  const lines = [];
  let line = '';
  for (const word of content.split(' ')) {
    if (line && (line + ' ' + word).length > limit) {
      lines.push(line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function paragraph(x, y, content, width, { size, leading = size * 1.38, ...style } = {}) {
  const lines = wrap(content, width, size);
  return {
    svg: lines.map((l, i) => text(x, y + i * leading, l, { size, ...style })).join(''),
    bottom: y + (lines.length - 1) * leading,
  };
}

/** Where each panel sits: `panelRect(pair, bit)` in card millimetres. */
export function panelRect(pair, bit) {
  const col = pair % COLUMNS;
  const row = Math.floor(pair / COLUMNS);
  const cellX = CARD.margin + col * GRID.cell;
  const cellY = GRID.top + row * GRID.rowPitch;
  return {
    x: cellX + (GRID.cell - PANEL.width) / 2 + 1.3,
    y: cellY + 3.8 + bit * 10.8,
    width: PANEL.width,
    height: PANEL.height,
    cellX,
    cellY,
  };
}

const DEFS = `<defs>
<linearGradient id="foil" x1="0" y1="0" x2="1" y2="1">
<stop offset="0" stop-color="#d4d7dc"/><stop offset="0.45" stop-color="#a9adb5"/>
<stop offset="0.55" stop-color="#c9ccd2"/><stop offset="1" stop-color="#9a9ea7"/>
</linearGradient>
<pattern id="foil-hatch" width="1.2" height="1.2" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
<line x1="0" y1="0" x2="0" y2="1.2" stroke="#ffffff" stroke-opacity="0.28" stroke-width="0.35"/>
</pattern>
</defs>`;

function panel(card, pair, bit, mode, scratched) {
  const r = panelRect(pair, bit);
  const cx = r.x + r.width / 2;
  const out = [];
  const tagHeight = 3;

  if (mode === 'mask') {
    return `<rect x="${num(r.x)}" y="${num(r.y)}" width="${r.width}" height="${r.height}" rx="0.8" fill="#000"/>`;
  }

  // The printed hash, on a tab hanging under the panel it belongs to.
  out.push(`<path d="M${num(r.x)} ${num(r.y + r.height - 1)}h${r.width}v${tagHeight + 0.2}a0.8 0.8 0 0 1 -0.8 0.8h-${num(r.width - 1.6)}a0.8 0.8 0 0 1 -0.8 -0.8z" fill="${TINT}"/>`);
  out.push(text(cx, r.y + r.height + 2.25, card.hashes[pair][bit], { size: 2.3, family: MONO, anchor: 'middle', spacing: 0.12 }));

  // The panel itself: a white well holding the secret code.
  out.push(`<rect x="${num(r.x)}" y="${num(r.y)}" width="${r.width}" height="${r.height}" rx="0.8" fill="#fff" stroke="${INK}" stroke-width="0.25"/>`);
  out.push(text(r.x - 1.5, r.y + r.height / 2 + 1.15, String(bit), { size: 3.2, weight: 700, anchor: 'middle', fill: MUTED }));

  const covered = mode === 'preview' && !(scratched && scratched[pair] && scratched[pair][bit]);
  if (covered) {
    const o = 0.15; // the foil overlaps the printed outline a little
    const box = `x="${num(r.x - o)}" y="${num(r.y - o)}" width="${num(r.width + 2 * o)}" height="${num(r.height + 2 * o)}" rx="0.9"`;
    out.push(`<rect ${box} fill="url(#foil)"/><rect ${box} fill="url(#foil-hatch)"/>`);
  } else if (card.secrets) {
    out.push(text(cx, r.y + r.height / 2 + 1.2, card.secrets[pair][bit], { size: 3.3, family: MONO, weight: 700, anchor: 'middle', spacing: 0.25 }));
  }
  return out.join('');
}

/**
 * Inner SVG markup of a card front (no <svg> wrapper, no <defs>).
 * options: url (verifier page), mode ('print' | 'preview' | 'mask'),
 * scratched ([[top, bottom], ...] panels shown as scratched in preview mode).
 */
export function frontMarkup(card, { url = DEFAULT_URL, mode = 'print', scratched = null } = {}) {
  const { width: W, height: H, margin: M } = CARD;
  const out = [];
  if (mode === 'mask') {
    out.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="none" stroke="#000" stroke-width="0.1"/>`);
    for (let pair = 0; pair < PAIRS; pair++) out.push(panel(card, pair, 0, mode), panel(card, pair, 1, mode));
    return out.join('');
  }

  out.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="#fff"/>`);

  // Header: what this is, which key it is, and room to write the message.
  const qrSide = 27;
  const qrX = W - M - qrSide;
  const textRight = qrX - 4;
  out.push(text(M, 9, 'LAMPORT ONE-TIME SIGNATURE', { size: 2.3, weight: 700, fill: ACCENT, spacing: 0.4 }));
  out.push(text(textRight, 9, card.id, { size: 2.9, family: MONO, weight: 700, anchor: 'end', spacing: 0.3 }));
  out.push(text(textRight - 21.5, 9, 'KEY', { size: 2.1, weight: 700, fill: MUTED, anchor: 'end', spacing: 0.3 }));
  out.push(text(M - 0.5, 19.2, 'SCRATCH TO SIGN', { size: 9.6, weight: 900, spacing: -0.1 }));
  out.push(text(M, 24.4, 'Hash your message to 16 bits. In every pair scratch ONE panel:', { size: 2.55, fill: INK }));
  out.push(text(M, 27.8, 'top for a 0, bottom for a 1. Never both. Never twice.', { size: 2.55, fill: INK }));
  out.push(text(M, 34, 'I SIGN', { size: 2.1, weight: 700, fill: MUTED, spacing: 0.3 }));
  out.push(`<line x1="${M + 10}" y1="34.4" x2="${textRight}" y2="34.4" stroke="${INK}" stroke-width="0.2"/>`);

  // QR code: the verifier page with this card's public key in the fragment.
  const qr = encodeQR(`${url}#${encodePublic(card)}`, { level: 'M' });
  const scale = qrSide / qr.size;
  out.push(`<path transform="translate(${qrX} ${M}) scale(${num(scale)})" d="${qrPath(qr)}" fill="${INK}" shape-rendering="crispEdges"/>`);
  out.push(text(qrX + qrSide / 2, M + qrSide + 2.9, 'SIGN · VERIFY · BREAK IT', { size: 1.75, weight: 700, fill: MUTED, anchor: 'middle', spacing: 0.22 }));

  // The sixteen pairs.
  for (let pair = 0; pair < PAIRS; pair++) {
    const r = panelRect(pair, 0);
    out.push(text(r.x + r.width / 2, r.cellY + 2.6, String(pair + 1).padStart(2, '0'), { size: 2.4, weight: 700, fill: ACCENT, anchor: 'middle', spacing: 0.2 }));
    out.push(panel(card, pair, 0, mode, scratched), panel(card, pair, 1, mode, scratched));
  }

  // Legend.
  out.push(text(M, 96.2, 'Under each panel: a secret code. Printed beneath it: the first 5 hex digits of that code’s SHA-256, the public key.', { size: 2.05, fill: MUTED }));
  out.push(text(M, 99.2, 'Toy sizes, for learning only. Do not protect anything real with this card.', { size: 2.05, fill: MUTED }));
  return out.join('');
}

/** Inner SVG markup of the card back. It is the same for every card. */
export function backMarkup({ url = DEFAULT_URL } = {}) {
  const { width: W, height: H, margin: M } = CARD;
  const out = [`<rect x="0" y="0" width="${W}" height="${H}" fill="#fff"/>`];
  const body = { size: 2.5, fill: INK };
  const heading = (x, y, label) => text(x, y, label, { size: 2.3, weight: 700, fill: ACCENT, spacing: 0.4 });

  out.push(heading(M, 9, 'WHAT YOU ARE HOLDING'));
  out.push(text(M - 0.3, 16.6, 'A signature made of nothing but hashes', { size: 6, weight: 900, spacing: -0.05 }));
  const intro = paragraph(M, 22.4,
    'This card is a Lamport one-time signature key (Leslie Lamport, 1979). Under each panel is a secret code. '
    + 'Printed beneath each panel is the SHA-256 hash of that code: together, the 32 hashes are the public key. '
    + 'A hash is easy to compute and hard to run backwards, and that is the whole trick.',
    W - 2 * M, { size: 2.7 });
  out.push(intro.svg);

  const gap = 5;
  const colWidth = (W - 2 * M - 2 * gap) / 3;
  const top = intro.bottom + 7.2;
  const columns = [
    ['1 · SIGN', [
      'Write your message on the front, then hash it down to 16 bits: scan the QR code, or use the command below.',
      'Go through the 16 pairs in order. Bit is 0: scratch the top panel. Bit is 1: scratch the bottom panel.',
      'The 16 codes now showing are your signature.',
    ]],
    ['2 · VERIFY', [
      'Anyone can hash the message again to learn which panels should be scratched, hash each code that shows, and compare it with the print.',
      'Only someone holding the unscratched card could have produced those 16 codes.',
    ]],
    ['3 · BREAK IT', [
      'Now sign a second message with the same card. Wherever the two messages differ, both secrets of a pair are out.',
      'Anyone can mix and match what is showing to sign messages you never saw. Every extra signature halves the bits still protecting you. That is why a key signs once.',
    ]],
  ];
  let columnsBottom = top;
  columns.forEach(([label, paragraphs], i) => {
    const x = M + i * (colWidth + gap);
    out.push(heading(x, top, label));
    let y = top + 4.4;
    for (const p of paragraphs) {
      const block = paragraph(x, y, p, colWidth, body);
      out.push(block.svg);
      y = block.bottom + 4.6;
    }
    columnsBottom = Math.max(columnsBottom, y - 4.6);
  });

  // Check-it-yourself strip.
  const stripTop = 77;
  out.push(`<rect x="0" y="${stripTop}" width="${W}" height="${H - stripTop}" fill="${TINT}"/>`);
  out.push(heading(M, stripTop + 5, 'CHECK IT WITH NOTHING BUT SHA-256'));
  const mono = { size: 2.05, family: MONO };
  const note = { size: 2.05, fill: MUTED };
  out.push(text(M, stripTop + 9.4, "printf %s 'lamport-scratch-v1|msg|KEY|your message' | sha256sum", mono));
  out.push(text(M, stripTop + 12.4, 'first 4 hex digits = the 16 bits, pair 01 first', note));
  out.push(text(M, stripTop + 16.6, "printf %s 'lamport-scratch-v1|box|KEY|07|1|CODE' | sha256sum", mono));
  out.push(text(M, stripTop + 19.6, 'first 5 hex digits = the hash printed under pair 07, panel 1', note));

  const side = paragraph(W - M - 46, stripTop + 9.4,
    'TOY SIZES. A real Lamport key has 256 pairs of 256-bit secrets. This card has 16 pairs of 20-bit secrets, so a phone can brute-force it in seconds. '
    + 'The idea is real, though: its descendants include SLH-DSA, a post-quantum signature standard.',
    46, { size: 2.05, fill: MUTED, leading: 2.95 });
  out.push(side.svg);
  out.push(text(M, H - 3.6, url.replace(/^https?:\/\//, '').replace(/\/$/, ''), { size: 2.05, family: MONO, weight: 700 }));
  return out.join('');
}

/** Wrap inner markup into a standalone SVG document sized in millimetres. */
export function svgDocument(inner, width = CARD.width, height = CARD.height, title = '') {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${num(width)}mm" height="${num(height)}mm" viewBox="0 0 ${num(width)} ${num(height)}">`
    + (title ? `<title>${esc(title)}</title>` : '') + DEFS + inner + '</svg>\n';
}

export function renderFront(card, options = {}) {
  return svgDocument(frontMarkup(card, options), CARD.width, CARD.height, `Lamport scratch card ${card.id}`);
}

export function renderBack(options = {}) {
  return svgDocument(backMarkup(options), CARD.width, CARD.height, 'Lamport scratch card, back');
}

export const PAPERS = {
  a4: { width: 297, height: 210, label: 'A4' },
  letter: { width: 279.4, height: 215.9, label: 'US Letter' },
};

/**
 * Impose up to four cards (inner markup) two-by-two on a landscape sheet.
 * On A4 the cards are full size and two straight cuts separate them; on other
 * paper they are scaled to fit a quarter sheet.
 */
export function renderSheet(cardMarkups, paper = PAPERS.a4, title = '') {
  const cellW = paper.width / 2;
  const cellH = paper.height / 2;
  const scale = Math.min(cellW / CARD.width, cellH / CARD.height, 1);
  const out = [`<rect x="0" y="0" width="${num(paper.width)}" height="${num(paper.height)}" fill="#fff"/>`];
  cardMarkups.slice(0, 4).forEach((markup, i) => {
    const x = (i % 2) * cellW + (cellW - CARD.width * scale) / 2;
    const y = Math.floor(i / 2) * cellH + (cellH - CARD.height * scale) / 2;
    out.push(`<g transform="translate(${num(x)} ${num(y)}) scale(${num(scale)})">${markup}</g>`);
  });
  // Cut guides: ticks at the sheet edges and a small cross in the middle.
  const tick = 4;
  const cut = (x1, y1, x2, y2) => `<line x1="${num(x1)}" y1="${num(y1)}" x2="${num(x2)}" y2="${num(y2)}" stroke="#000" stroke-width="0.1"/>`;
  out.push(
    cut(cellW, 0, cellW, tick), cut(cellW, paper.height - tick, cellW, paper.height),
    cut(0, cellH, tick, cellH), cut(paper.width - tick, cellH, paper.width, cellH),
    cut(cellW - 1.5, cellH, cellW + 1.5, cellH), cut(cellW, cellH - 1.5, cellW, cellH + 1.5),
  );
  return svgDocument(out.join(''), paper.width, paper.height, title);
}
