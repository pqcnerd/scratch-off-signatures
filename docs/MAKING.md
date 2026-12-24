# Making the cards

The generator gives you artwork with the secret codes printed in the open.
Turning that into a scratch card means putting an opaque, scratchable layer
over 32 small panels per card. Make one test card before committing to a batch.

## 1. Deal and print

```sh
node bin/scratch-cards.js --count 40 --pdf
```

- Use A4 card stock of 250 g/m² or heavier, so the codes do not show through
  to the back. For US Letter, add `--paper letter`; the cards are scaled to 94%.
- Print `out/sheets.pdf` (or `out/sheets.html` from a browser) in landscape at
  100% scale, double-sided, flipping on the short edge. Odd pages are fronts,
  even pages are backs.
- The back is the same on every card, so nothing has to line up between the
  two sides. If your backs come out upside down, the cards still work.
- Each card keeps its text and panels 6 mm in from its edge, so a printer that cannot
  print to the edge of the sheet loses nothing.

## 2. Cover the panels

The numbers you need, on a full-size (A4) card:

| | |
| --- | --- |
| Panel outline | 13 × 6.5 mm |
| Area the code occupies | about 9 × 3 mm, centred in the panel |
| Panel spacing across | 17 mm |
| Panel spacing down, within a pair | 10.8 mm |
| Panels per card | 32 |

The cover has to hide the code and must not hide the printed hash, which sits
directly under each panel. `out/sheet-mask.svg` shows every panel on the sheet
as a solid shape at the same size and position as the printed fronts.

**Scratch-off stickers.** The quickest route for a few dozen cards. Any opaque
sticker between roughly 10 × 4 mm and 16 × 8 mm does the job. Narrow strips
sold for gift cards and vouchers (6 to 8 mm tall and 30 to 45 mm long) can be
cut into two or three pieces each. It is 32 stickers a card, so recruit help.

**Scratch paint.** Mix two parts acrylic paint (metallic silver looks the
part) with one part washing-up liquid. Bare card soaks the paint up, so first
seal the panels with clear packing tape or a strip of laminate, then paint
through a stencil cut from `sheet-mask.svg`. Two thin coats, drying between
them, cover better than one thick one.

**A print shop.** Shops that make scratch cards usually ask for a second file
marking where the scratch ink goes. Give them the fronts as artwork and
`sheet-mask.svg` (or `mask.svg` for single cards) as that layer. Every card is
different, so say that the job is variable data, one front per card. Remember
that the shop sees every secret.

## 3. Check, cut, clean up

- Hold a covered card up to a bright light and photograph it with a flash. If
  you can make out a code, add a coat or use a darker sticker.
- Cut each A4 sheet once across and once down, along the tick marks.
- Scan one card's QR code and sign something with it. The companion page must
  be live at the URL the cards were dealt with; see the README.
- Delete `out/` when you are done. Whoever has those files can sign for every
  card in the batch.

## Handing them out

One card signs one message, so give people a reason to choose it: an IOU, a
prediction about the next talk, a vote. Have them write the message on the
line on the front before scratching.

The second act needs a volunteer who has already signed: ask them to sign
something else with the same card, then scan it and press "Find messages this
card already signs".
