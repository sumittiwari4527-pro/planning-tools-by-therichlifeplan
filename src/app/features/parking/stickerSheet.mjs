// How many stickers fit on one print-shop sheet, and where. Sizes in mm.
// Stickers touch each other, so one straight cut separates two of them.

/** Colour past the outer cut lines, and the white edge around it that holds the cut marks. */
const ROOM = [
  { bleed: 3, margin: 7 },
  { bleed: 2, margin: 7 },
];

/** Tries the sheet both ways up and returns the layout with the most stickers, or null if none fits. */
export const sheetLayout = (sticker, sheet) => {
  let best = null;
  for (const { bleed, margin } of ROOM)
    for (const [w, h] of [[sheet.w, sheet.h], [sheet.h, sheet.w]]) {
      const fit = (length, size) => Math.floor((length - 2 * (margin + bleed)) / size + 1e-9);
      const cols = fit(w, sticker.w), rows = fit(h, sticker.h);
      if (cols > 0 && rows > 0 && cols * rows > (best?.perSheet ?? 0)) best = { w, h, bleed, cols, rows, perSheet: cols * rows };
    }
  return best;
};
