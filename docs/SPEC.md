# Card format, version 1

Everything a card or the companion page computes is a SHA-256 of a short text
string, so any of it can be checked by hand with `sha256sum`. The reference
implementation is [`src/lamport.js`](../src/lamport.js).

## Parameters

| | |
| --- | --- |
| Pairs | 16, numbered 01 to 16 |
| Panels per pair | 2: panel 0 (top) and panel 1 (bottom) |
| Key id | 8 characters, Crockford base32 |
| Secret code | 4 characters, Crockford base32 (20 bits) |
| Printed hash | 5 lowercase hex digits (20 bits) |
| Tag | `lamport-scratch-v1` |

Crockford base32 is the alphabet `0123456789ABCDEFGHJKMNPQRSTVWXYZ`: no I, L, O
or U. When a code is typed in, lower case is raised, spaces and hyphens are
dropped, `O` is read as `0`, and `I` and `L` are read as `1`.

## Keys

A card's private key is 32 secret codes, one per panel, each drawn uniformly at
random. Its public key is the 32 printed hashes. The hash printed under panel
`BIT` of pair `PAIR` is the first 5 hex digits of

```
SHA-256( "lamport-scratch-v1|box|" KEY "|" PAIR "|" BIT "|" CODE )
```

where `KEY` is the key id, `PAIR` is two digits (`01` to `16`), `BIT` is `0` or
`1`, and `CODE` is the secret. The string is ASCII. Binding the key id, pair
and panel into every hash means a guess at one panel is no help with any other
panel or any other card.

## Message bits

A message is first normalised, so that retyping it on another keyboard gives
the same bits:

1. Unicode normalisation form NFKC.
2. `‘ ’ ‚ ‛ ′` become `'`, and `“ ” „ ‟` become `"`.
3. Every run of whitespace becomes one space.
4. Leading and trailing spaces are removed.

Letter case is kept. The message's 16 bits are the first 4 hex digits of

```
SHA-256( "lamport-scratch-v1|msg|" KEY "|" MESSAGE )
```

with `MESSAGE` encoded as UTF-8. Read as binary, the leftmost bit belongs to
pair 01 and the rightmost to pair 16. The key id is part of the string, so the
same message calls for different panels on different cards.

## Signing and verifying

To sign, reveal for each pair the code under the panel its bit names: panel 0
for a 0 bit, panel 1 for a 1 bit. The signature is those 16 codes.

To verify, compute the message bits, and for each pair check that the code
shown under the named panel hashes to the value printed beneath it. All 16
must match.

## The link in the QR code

```
<verifier URL> "#" "1." KEY "." PUBLIC
```

`PUBLIC` is the 32 printed hashes concatenated in card order (pair 01 panel 0,
pair 01 panel 1, pair 02 panel 0, and so on), which is 160 hex digits or 80
bytes, written as base64url without padding (107 characters). The leading `1`
is the format version. Everything after `#` stays in the browser. The QR code
uses byte mode at error correction level M.

## Worked example

The specimen card in [`examples/`](../examples/) has key id `FEV3GNV6`. Its
secrets are public, so it makes a good test vector and a bad key.

The message `I owe Bob a beer`:

```
$ printf %s 'lamport-scratch-v1|msg|FEV3GNV6|I owe Bob a beer' | sha256sum
dad97cf5a3bebc16...
```

`dad9` is `1101 1010 1101 1001`, so pairs 01, 02, 04, 05, 07, 09, 10, 12, 13
and 16 show their bottom panel and the rest their top panel. The signature is

```
3Y59 TTCF TAME FY8V E5FM RZPZ XK61 6X84 0DKB 4RT8 M44D AT3R BJGY R2BN YVH2 9PBT
```

Checking the first code, which sits under pair 01, panel 1, where the card
prints `47340`:

```
$ printf %s 'lamport-scratch-v1|box|FEV3GNV6|01|1|3Y59' | sha256sum
47340f7bc193919d...
```

Now the same card signs `I owe Bob a car`, whose bits are `67ec`, or
`0110 0111 1110 1100`. The two messages differ in 10 of 16 bits, so 10 pairs
show both codes and 6 pairs show one. A random message fits what is showing 1
time in 2^6 = 64. Counting up through `I owe you 1 beers`, `I owe you 2 beers`
and so on, the tenth already fits:

```
$ printf %s 'lamport-scratch-v1|msg|FEV3GNV6|I owe you 10 beers' | sha256sum
f3dd9b957d6c2a7a...
```

`f3dd` is `1111 0011 1101 1101`, and every panel it names is already showing:

```
3Y59 TTCF CRFN FY8V 9918 RZPZ XK61 KWK8 0DKB 4RT8 M44D AT3R BJGY 426G YVH2 9PBT
```

That is a valid signature on a message the card's owner never saw.

## Specimen cards

`--seed` and `examples/` use a deterministic byte stream in place of the system
random number generator: block `n` (from 0) is
`SHA-256("lamport-scratch-v1|seed|" SEED "|" n)`. Each character is one byte
of the stream reduced to its low 5 bits. The key id is drawn first, then the
codes in card order. Anyone who knows the seed knows the secrets.
