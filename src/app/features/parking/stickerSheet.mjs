// How many stickers fit on one print-shop sheet, and where. Sizes in mm.

/** Colour past the cut line, white space between stickers, and the edge printers can't reach. The second is for smaller sheets. */
const ROOM = [
  { bleed: 3, gap: 4, margin: 8 },
  { bleed: 2, gap: 2, margin: 5 },
];

/** Tries the sheet both ways up and returns the layout with the most stickers, or null if none fits. */
export const sheetLayout = (sticker, sheet) => {
  let best = null;
  for (const { bleed, gap, margin } of ROOM)
    for (const [w, h] of [[sheet.w, sheet.h], [sheet.h, sheet.w]]) {
      const fit = (length, size) => Math.floor((length - 2 * margin + gap) / (size + 2 * bleed + gap) + 1e-9);
      const cols = fit(w, sticker.w), rows = fit(h, sticker.h);
      if (cols > 0 && rows > 0 && cols * rows > (best?.perSheet ?? 0)) best = { w, h, bleed, gap, cols, rows, perSheet: cols * rows, between: 2 * bleed + gap };
    }
  return best;
};
