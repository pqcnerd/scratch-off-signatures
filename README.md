# Scratch to Sign

A Lamport one-time signature you can hold: a scratch card with sixteen pairs of
panels. You sign a message by scratching one panel in each pair. Anyone can
check the signature against the hashes printed on the card. Sign a second
message with the same card and anyone can forge a third, which is exactly why
these keys are one-time.

| Fresh key | Signed once | Signed twice |
| --- | --- | --- |
| ![An unscratched card](examples/specimen-fresh.svg) | ![The card after signing one message](examples/specimen-signed.svg) | ![The card after signing two messages](examples/specimen-signed-twice.svg) |

It is a toy: the secrets are 20 bits long so that they fit under a panel. The
[sizes section](#honest-sizes) says what that costs. Do not protect anything
real with it.

## How the card works

Under each panel is a secret code. Printed beneath each panel is the first 5
hex digits of that code's SHA-256. The 32 printed hashes are the public key;
the 32 covered codes are the private key.

1. **Sign.** Hash your message down to 16 bits. For pair 01 to pair 16, scratch
   the top panel if the bit is 0 and the bottom panel if it is 1. The 16 codes
   now showing are the signature.
2. **Verify.** Hash the message again to see which panels should be showing,
   hash each code that shows, and compare with the print. Nobody without the
   unscratched card could have known those 16 codes.
3. **Break it.** Sign a different message with the same card. Wherever the two
   messages' bits differ, both codes of a pair are showing, and any message
   that can be spelled from showing panels now verifies. With two signatures
   out, about half the pairs are fully exposed and a forger needs a few hundred
   tries to find a third message that fits.

The QR code on each card opens a companion page that does the hashing: it
shows which panels a message calls for, checks codes as you type them in, hunts
for forgeries once a card has signed twice, and brute-forces a covered panel to
show what toy sizes cost. It runs entirely in the browser. Opened without a
card, it deals a virtual one you can scratch by clicking.

You can also check a card with nothing but `sha256sum`; the two commands are
printed on the back of every card and specified in [docs/SPEC.md](docs/SPEC.md).

## Make a batch

Needs Node 20 or newer. No dependencies to install for generating cards.

```sh
node bin/scratch-cards.js --count 40 --pdf
```

This deals 40 fresh keys and writes `out/`:

| File | What it is |
| --- | --- |
| `sheets.html`, `sheets.pdf` | Print this. A4 landscape, four cards per sheet, fronts and backs alternating for double-sided printing. |
| `sheet-mask.svg`, `mask.svg` | Where the scratch-off layer goes, for a stencil or a print shop. |
| `cards/<KEY>-front.svg` | One card as printed, codes visible. |
| `cards/<KEY>-preview.svg` | The same card as it looks once covered. |
| `back.svg`, `sheet-back.svg` | The back, identical for every card. |
| `cards.json` | Public keys and links. Secrets are left out unless you pass `--keep-secrets`. |

The printed fronts show every secret code. Covering the panels is the manual
step: scratch-off stickers, scratch paint through a stencil, or a print shop's
scratch ink. [docs/MAKING.md](docs/MAKING.md) walks through all three.

Options: `--count`, `--out`, `--paper a4|letter`, `--url`, `--pdf`, `--seed`,
`--keep-secrets`; see `node bin/scratch-cards.js --help`. `--pdf` needs a local
Chrome or Chromium; without one, open `sheets.html` and print from there.

### The verifier URL is printed on the cards

Each QR code holds `<url>#1.<key id>.<public key>`. The default `<url>` is
`https://pqcnerd.github.io/scratch-off-signatures/`, so that page has to be
live before cards are handed out. It is plain static files with no build step:
serve this repository's root from any static host (on GitHub Pages: deploy from
the `main` branch, root folder), or pass `--url` to point cards somewhere else.
To try it locally, run `npm run serve` and open <http://localhost:8137/>.

## Honest sizes

| | Lamport as designed | This card |
| --- | --- | --- |
| Pairs (bits of message digest) | 256 | 16 |
| Each secret | 256 bits | 20 bits, 4 characters |
| Each printed hash | 256 bits | 20 bits, 5 hex digits |
| Public key | 16 KiB | 32 hashes, 80 bytes |
| Signature | 8 KiB | 16 codes |
| Guessing one covered secret | 2^256 hashes | 2^20 hashes, about a second |

Three different things fail on the card, and only the last is the lesson:

- **Small secrets.** A covered code can be found from its printed hash by
  trying all 1,048,576 possibilities. The page does this on request.
- **Small digest.** One signature fits any message whose 16 bits happen to
  match, which is 1 message in 65,536.
- **Key reuse.** A message fits what is showing with odds of 1 in 2^u, where u
  is the number of pairs showing exactly one panel. One signature leaves u at
  16; each further signature roughly halves it. This is true at every size,
  and it is the reason a Lamport key signs once.

Whoever prints the cards sees every secret, so the printer is a trusted dealer.
For a handout that teaches the idea, that is fine.

## Repository layout

```
bin/scratch-cards.js   card generator (command line)
src/lamport.js         the scheme: keys, signing, verifying, forging, guessing
src/card.js            card artwork and sheet imposition, as SVG
src/qr.js              QR code encoder
src/sha256.js          SHA-256
index.html, web/       the companion page
examples/              specimen artwork (public secrets, never a real key)
docs/SPEC.md           exact formats, with a worked example
docs/MAKING.md         printing and covering the cards
test/                  node --test
```

## Development

```sh
npm install        # only needed for tests: installs the QR decoder they use
npm test
npm run examples   # regenerate examples/ from the fixed specimen seed
npm run serve      # the companion page at http://localhost:8137/
```

## Background

Leslie Lamport described the scheme in *Constructing Digital Signatures from a
One Way Function* (SRI International, 1979). It needs nothing but a hash
function, which is why its descendants, such as SLH-DSA (FIPS 205), are among
the signature schemes standardised for a world with quantum computers.

## Licence

MIT. See [LICENSE](LICENSE).
