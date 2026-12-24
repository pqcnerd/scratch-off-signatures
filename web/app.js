// Companion page for the scratch cards. A card arrives either through the QR
// code (public key in the URL fragment: a "paper" card, whose codes you type in
// as you scratch) or is dealt on the spot (a "virtual" card you scratch by
// clicking). Everything below works from one piece of state: which panels are
// showing, and with which code.

import {
  PAIRS, SECRET_LEN, SECRET_SPACE, generateCard, decodePublic, encodePublic, messageBits, messageString,
  boxString, normalizeCode, normalizeMessage, checkBox, exposure, forge, crackRange,
} from '../src/lamport.js';
import { sha256Hex } from '../src/sha256.js';

const $ = (id) => document.getElementById(id);
const pad2 = (n) => String(n).padStart(2, '0');
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

const state = {
  card: null,
  virtual: true,
  revealed: [], // revealed[pair][bit] = code string, or null while covered
  guessed: new Set(), // "pair:bit" for panels opened by brute force
  forged: new Set(), // normalized messages that came out of the forgery search
  message: '',
};
let panels = []; // panels[pair][bit] = the slot element holding that panel
let job = 0; // bumping this cancels any running search

// ---- Loading and saving ----------------------------------------------------

function storageKey() {
  return `scratch-to-sign:${state.card.id}`;
}

function save() {
  if (state.virtual) return;
  try {
    localStorage.setItem(storageKey(), JSON.stringify({
      revealed: state.revealed, guessed: [...state.guessed], message: state.message,
    }));
  } catch { /* private mode or full storage: the page still works */ }
}

function restore() {
  if (state.virtual) return;
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey()) || 'null');
    if (!saved) return;
    for (let pair = 0; pair < PAIRS; pair++) {
      for (const bit of [0, 1]) {
        const code = saved.revealed?.[pair]?.[bit];
        if (typeof code === 'string' && checkBox(state.card, pair, bit, code)) state.revealed[pair][bit] = code;
      }
    }
    for (const key of saved.guessed || []) {
      const [pair, bit] = String(key).split(':').map(Number);
      if (state.revealed[pair]?.[bit]) state.guessed.add(`${pair}:${bit}`);
    }
    if (typeof saved.message === 'string') state.message = saved.message.slice(0, 280);
  } catch { /* unreadable saved state: start clean */ }
}

function start({ forceVirtual = false } = {}) {
  job++;
  const fragment = location.hash.slice(1);
  let card = null;
  $('link-error').hidden = true;
  if (fragment && !forceVirtual) {
    try {
      card = decodePublic(fragment);
    } catch (error) {
      $('link-error').textContent = `That link did not load a card. ${error.message} Scan the QR code again; meanwhile, here is a virtual card.`;
      $('link-error').hidden = false;
    }
  }
  state.virtual = !card;
  state.card = card || generateCard();
  state.revealed = Array.from({ length: PAIRS }, () => [null, null]);
  state.guessed = new Set();
  state.forged = new Set();
  state.message = '';
  restore();

  $('card-id').textContent = state.card.id;
  $('lede').textContent = state.virtual
    ? 'This page goes with a paper scratch card: scan the QR code on a card to load it here. Until then, this is a virtual card, dealt in your browser just now.'
    : 'Type a message to see which panels it calls for, then scratch them on the card and type in each code. Checking someone else\'s card works the same way: type their message and the codes that are showing.';
  $('card-kind').textContent = state.virtual
    ? 'Virtual card. Click a panel to scratch it.'
    : 'Paper card. Type each code into its panel as you scratch.';
  $('reset').textContent = state.virtual ? 'Cover all panels again' : 'Forget the codes I typed';
  $('deal').textContent = state.virtual ? 'Deal a new virtual card' : 'Try a virtual card instead';
  $('public-link').hidden = !state.virtual;
  $('public-link').href = `#${encodePublic(state.card)}`;
  $('sign-now').hidden = !state.virtual;
  $('message').value = state.message;
  $('hits').replaceChildren();
  $('forge-status').textContent = '';
  $('crack-status').textContent = '';
  $('card-status').textContent = '';
  setBusy(false);

  buildCard();
  refresh();
}

// ---- The card --------------------------------------------------------------

function buildCard() {
  const root = $('pairs');
  root.replaceChildren();
  panels = [];
  for (let pair = 0; pair < PAIRS; pair++) {
    const el = document.createElement('div');
    el.className = 'pair';
    const number = document.createElement('div');
    number.className = 'pair-number';
    number.textContent = pad2(pair + 1);
    el.append(number);
    panels.push([]);
    for (const bit of [0, 1]) {
      const slot = document.createElement('div');
      slot.className = 'slot';
      const label = document.createElement('span');
      label.className = 'bit';
      label.textContent = bit;
      label.setAttribute('aria-hidden', 'true');
      const hash = document.createElement('div');
      hash.className = 'hash';
      hash.textContent = state.card.hashes[pair][bit];
      slot.append(label, document.createElement('span'), hash);
      el.append(slot);
      panels[pair].push(slot);
      drawPanel(pair, bit);
    }
    root.append(el);
  }
}

function drawPanel(pair, bit) {
  const slot = panels[pair][bit];
  const where = `Pair ${pair + 1}, panel ${bit}`;
  const code = state.revealed[pair][bit];
  let el;
  if (code) {
    el = document.createElement('div');
    el.className = 'panel open' + (state.guessed.has(`${pair}:${bit}`) ? ' guessed' : '');
    el.textContent = code;
    el.setAttribute('aria-label', `${where}: code ${code}`);
  } else if (state.virtual) {
    el = document.createElement('button');
    el.type = 'button';
    el.className = 'panel foil';
    el.setAttribute('aria-label', `${where}: covered. Scratch it.`);
    el.addEventListener('click', () => reveal(pair, bit, state.card.secrets[pair][bit]));
  } else {
    el = document.createElement('input');
    el.type = 'text';
    el.className = 'panel foil';
    el.maxLength = SECRET_LEN;
    el.placeholder = '····';
    el.autocomplete = 'off';
    el.spellcheck = false;
    el.setAttribute('autocapitalize', 'characters');
    el.setAttribute('autocorrect', 'off');
    el.setAttribute('aria-label', `${where}: type the code showing on your card`);
    el.addEventListener('input', () => typed(el, pair, bit));
  }
  slot.children[1].replaceWith(el);
}

function typed(input, pair, bit) {
  const code = normalizeCode(input.value);
  input.value = code;
  input.classList.remove('wrong');
  $('card-status').textContent = '';
  if (code.length < SECRET_LEN) return;
  if (checkBox(state.card, pair, bit, code)) {
    reveal(pair, bit, code);
    const next = document.querySelector('input.panel.wanted');
    if (next) next.focus();
    return;
  }
  input.classList.add('wrong');
  $('card-status').textContent = checkBox(state.card, pair, 1 - bit, code)
    ? `${code} is the code for the other panel of pair ${pad2(pair + 1)}. Type it in panel ${1 - bit}.`
    : `${code} does not hash to ${state.card.hashes[pair][bit]}, the value printed under pair ${pad2(pair + 1)}, panel ${bit}. Check the code and which panel it is under.`;
}

function reveal(pair, bit, code, { guessed = false } = {}) {
  if (state.revealed[pair][bit]) return;
  state.revealed[pair][bit] = code;
  if (guessed) state.guessed.add(`${pair}:${bit}`);
  drawPanel(pair, bit);
  save();
  refresh();
}

// ---- Derived views ---------------------------------------------------------

function currentBits() {
  return normalizeMessage(state.message) ? messageBits(state.card.id, state.message) : null;
}

function refresh() {
  const bits = currentBits();
  const shown = state.revealed.map(([a, b]) => [Boolean(a), Boolean(b)]);

  // Outline the panels the message calls for.
  for (let pair = 0; pair < PAIRS; pair++) {
    for (const bit of [0, 1]) {
      const el = panels[pair][bit].children[1];
      el.classList.toggle('wanted', Boolean(bits) && bits[pair] === bit && !shown[pair][bit]);
    }
  }

  // The sixteen bits, each with where it stands.
  const cells = [];
  let have = 0, other = 0, guessedUsed = 0;
  if (bits) {
    bits.forEach((bit, pair) => {
      const cell = document.createElement('div');
      const which = bit ? 'bottom' : 'top';
      let mark = which;
      let said = `${which} panel, still covered`;
      cell.className = 'bit-cell';
      if (shown[pair][bit]) {
        have++;
        if (state.guessed.has(`${pair}:${bit}`)) guessedUsed++;
        cell.classList.add('ok');
        mark = '\u2713';
        said = `${which} panel, showing`;
      } else if (shown[pair][1 - bit]) {
        other++;
        cell.classList.add('other');
        mark = '\u2717';
        said = `${which} panel is covered, the other one is showing`;
      }
      cell.setAttribute('role', 'img');
      cell.setAttribute('aria-label', `Pair ${pair + 1}: bit ${bit}, ${said}`);
      cell.title = `Pair ${pad2(pair + 1)}: bit ${bit}, ${said}`;
      const small = document.createElement('small');
      small.textContent = pad2(pair + 1);
      const b = document.createElement('b');
      b.textContent = bit;
      const span = document.createElement('span');
      span.textContent = mark;
      cell.append(small, b, span);
      cells.push(cell);
    });
  }
  $('bits').replaceChildren(...cells);

  const verdict = $('verdict');
  verdict.className = 'verdict';
  if (!bits) {
    verdict.textContent = 'Type a message to see the 16 bits it hashes to and the panels they call for.';
  } else if (have === PAIRS) {
    verdict.classList.add('valid');
    verdict.textContent = 'Valid signature: every panel this message calls for is showing, and each code matches its printed hash.'
      + (guessedUsed ? ` ${plural(guessedUsed, 'code')} came from guessing in step 3, not from scratching.` : '')
      + (state.forged.has(normalizeMessage(state.message)) ? ' Nobody chose to sign this message. That is the forgery.' : '');
  } else if (other > 0) {
    verdict.classList.add('invalid');
    verdict.textContent = `Not signed. ${have} of 16 panels are showing, and ${plural(other, 'pair')} ${other === 1 ? 'shows' : 'show'} the other panel instead: this card has signed something else. Scratching the rest would sign twice.`;
  } else if (have === 0) {
    verdict.textContent = state.virtual
      ? 'Not signed yet. Scratch the 16 outlined panels to sign it.'
      : 'Scratch the 16 outlined panels on your card to sign, or type in the codes already showing to verify.';
  } else {
    verdict.textContent = `${have} of 16 panels showing so far.`;
  }
  $('sign-now').disabled = !bits || have === PAIRS;

  // Check-by-hand commands.
  const quote = (s) => `'${s.replace(/'/g, "'\\''")}'`;
  if (bits) {
    const str = messageString(state.card.id, state.message);
    const hex = sha256Hex(str);
    $('hand-message').textContent = `printf %s ${quote(str)} | sha256sum\n# ${hex.slice(0, 4)}${hex.slice(4, 16)}...  ->  ${hex.slice(0, 4)} = ${bits.join('').replace(/(.{4})(?=.)/g, '$1 ')}`;
  } else {
    $('hand-message').textContent = `printf %s ${quote(messageString(state.card.id, 'your message'))} | sha256sum`;
  }
  let example = null;
  for (let pair = 0; pair < PAIRS && !example; pair++) {
    for (const bit of [0, 1]) if (state.revealed[pair][bit] && !example) example = [pair, bit, state.revealed[pair][bit]];
  }
  if (example) {
    const [pair, bit, code] = example;
    const str = boxString(state.card.id, pair, bit, code);
    $('hand-box').textContent = `printf %s ${quote(str)} | sha256sum\n# ${sha256Hex(str).slice(0, 16)}...  ->  ${state.card.hashes[pair][bit]} is printed under pair ${pad2(pair + 1)}, panel ${bit}`;
  } else {
    $('hand-box').textContent = `printf %s ${quote(boxString(state.card.id, 6, 1, 'CODE'))} | sha256sum\n# first 5 hex digits = the hash printed under pair 07, panel 1`;
  }

  // How exposed the key is.
  const ex = exposure(shown);
  const stat = (label, value) => {
    const div = document.createElement('div');
    const dt = document.createElement('dt');
    dt.textContent = label;
    const dd = document.createElement('dd');
    dd.textContent = value;
    div.append(dt, dd);
    return div;
  };
  $('stats').replaceChildren(stat('Pairs showing both', ex.both), stat('Pairs showing one', ex.single), stat('Pairs untouched', ex.none));
  const odds = ex.oddsOneIn.toLocaleString('en-US');
  let text;
  if (ex.none === PAIRS) {
    text = 'Nothing is showing yet, so there is nothing to build a forgery from. Sign a message, then sign a different one.';
  } else if (ex.none > 0) {
    text = `${plural(ex.none, 'pair')} ${ex.none === 1 ? 'has' : 'have'} no panel showing, so no message at all can be spelled from what shows. Finish a signature first.`;
  } else if (ex.single === 0) {
    text = 'Every secret is showing. This card now signs any message whatsoever.';
  } else if (ex.both === 0) {
    text = `One signature is showing. A random message fits it 1 time in ${odds}: only when its 16 bits happen to be identical. That is the toy-sized digest, not a broken key; with a real 256-bit digest those odds are 1 in 2^256.`;
  } else {
    text = `${plural(ex.both, 'pair')} ${ex.both === 1 ? 'shows' : 'show'} both secrets, so only ${plural(ex.single, 'bit')} still ${ex.single === 1 ? 'constrains' : 'constrain'} a forger: a random message fits 1 time in ${odds}. Each further signature roughly halves the bits that are left.`;
  }
  $('odds').textContent = text;
  $('forge').disabled = busy === 'crack' || (!busy && ex.none > 0);
  const covered = PAIRS * 2 - ex.both * 2 - ex.single;
  $('crack-one').disabled = busy === 'forge' || (!busy && covered === 0);
  $('crack-all').disabled = busy || covered === 0;
}

// ---- Long-running searches -------------------------------------------------

let busy = false;

function setBusy(value) {
  busy = value;
  $('crack-one').textContent = busy === 'crack' ? 'Stop' : 'Guess one covered panel';
  $('forge').textContent = busy === 'forge' ? 'Stop' : 'Find messages this card already signs';
}

const pause = () => new Promise((resolve) => setTimeout(resolve));

async function runForge() {
  if (busy === 'forge') {
    job++;
    return;
  }
  if (busy) return;
  const mine = ++job;
  setBusy('forge');
  refresh();
  const template = $('template').value.trim() || 'I owe you {n} beers';
  const shown = state.revealed.map(([a, b]) => [Boolean(a), Boolean(b)]);
  const wanted = 5;
  const limit = 5_000_000;
  const hits = [];
  $('hits').replaceChildren();
  let next = 1;
  while (job === mine && hits.length < wanted && next <= limit) {
    const result = forge(state.card.id, shown, template, { start: next, limit: 20000, max: wanted - hits.length });
    next = result.next;
    for (const message of result.found) {
      hits.push(message);
      state.forged.add(normalizeMessage(message));
      const li = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = message;
      const small = document.createElement('small');
      small.textContent = 'Load it into step 1 and watch it verify';
      button.append(small);
      button.addEventListener('click', () => {
        $('message').value = message;
        state.message = message;
        save();
        refresh();
        $('sign-title').scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      li.append(button);
      $('hits').append(li);
    }
    $('forge-status').textContent = `Tried ${(next - 1).toLocaleString('en-US')} messages, found ${hits.length}.`;
    await pause();
  }
  if (job !== mine && busy !== 'forge') return; // the card changed under us
  const tried = (next - 1).toLocaleString('en-US');
  $('forge-status').textContent = hits.length
    ? `Tried ${tried} messages; ${hits.length === 1 ? 'this one is' : `these ${hits.length} are`} already signed by the panels that are showing.`
    : `Tried ${tried} messages and none fit. Change the wording and try again.`;
  setBusy(false);
  refresh();
}

function coveredPanels() {
  const list = [];
  for (let pair = 0; pair < PAIRS; pair++) {
    for (const bit of [0, 1]) if (!state.revealed[pair][bit]) list.push([pair, bit]);
  }
  return list;
}

async function runCrack(all) {
  if (busy === 'crack') {
    job++;
    return;
  }
  if (busy) return;
  const mine = ++job;
  setBusy('crack');
  refresh();
  const began = performance.now();
  const targets = all ? coveredPanels() : coveredPanels().slice(0, 1);
  let opened = 0, last = '';
  const status = $('crack-status');
  for (const [pair, bit] of targets) {
    const hash = state.card.hashes[pair][bit];
    const name = `pair ${pad2(pair + 1)}, panel ${bit}`;
    let code = null;
    const step = 30000;
    for (let from = 0; from < SECRET_SPACE && !code && job === mine; from += step) {
      code = crackRange(state.card.id, pair, bit, hash, from, Math.min(from + step, SECRET_SPACE));
      status.textContent = `Guessing ${name}: ${Math.min(from + step, SECRET_SPACE).toLocaleString('en-US')} of ${SECRET_SPACE.toLocaleString('en-US')} codes tried...`;
      await pause();
    }
    if (job !== mine) break;
    if (!code) {
      last = `No 4-character code hashes to ${hash} (${name}), so this card was not made by this project's generator.`;
      continue;
    }
    opened++;
    const real = state.virtual ? state.card.secrets[pair][bit] : null;
    last = `${code} hashes to ${hash}, the value printed under ${name}`
      + (real && real !== code ? `. The card really holds ${real} there: two codes share that 20-bit hash, and a verifier cannot tell them apart.` : '.');
    reveal(pair, bit, code, { guessed: true });
  }
  if (job !== mine && busy !== 'crack') return; // the card changed under us
  const seconds = ((performance.now() - began) / 1000).toFixed(1);
  if (opened === 0) {
    status.textContent = last || 'Stopped.';
  } else if (all) {
    status.textContent = `Opened ${plural(opened, 'panel')} in ${seconds} s without scratching anything`
      + (coveredPanels().length === 0 ? '. Every secret is out: this card signs any message.' : '.') + ` Last one: ${last}`;
  } else {
    status.textContent = `Found in ${seconds} s. ${last} With 256-bit secrets the same search would outlast the universe.`;
  }
  setBusy(false);
  refresh();
}

// ---- Wiring ----------------------------------------------------------------

$('message').addEventListener('input', (event) => {
  state.message = event.target.value;
  save();
  refresh();
});

$('sign-now').addEventListener('click', () => {
  const bits = currentBits();
  if (!bits || !state.virtual) return;
  const mine = job;
  bits.forEach((bit, pair) => {
    setTimeout(() => {
      if (job === mine) reveal(pair, bit, state.card.secrets[pair][bit]);
    }, pair * 45);
  });
});

$('reset').addEventListener('click', () => {
  job++;
  state.revealed = Array.from({ length: PAIRS }, () => [null, null]);
  state.guessed = new Set();
  state.forged = new Set();
  $('hits').replaceChildren();
  $('forge-status').textContent = '';
  $('crack-status').textContent = '';
  $('card-status').textContent = '';
  setBusy(false);
  save();
  buildCard();
  refresh();
});

$('deal').addEventListener('click', () => {
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  start({ forceVirtual: true });
});

$('forge').addEventListener('click', runForge);
$('crack-one').addEventListener('click', () => runCrack(false));
$('crack-all').addEventListener('click', () => runCrack(true));
window.addEventListener('hashchange', () => start());

start();
