// How many stickers fit on one print-shop sheet, and where. Sizes in mm.

/** Colour past the cut line, white space between neighbours, and the white edge of the sheet. The second set is for smaller sheets. */
const JOINED = [
  { bleed: 3, gap: 0, margin: 7 }, // the edge holds the cut marks
  { bleed: 2, gap: 0, margin: 7 },
];
const SPACED = [
  { bleed: 3, gap: 4, margin: 8 },
  { bleed: 2, gap: 2, margin: 5 },
];

/**
 * Tries the sheet both ways up and returns the layout with the most stickers, or null if none fits.
 * Joined stickers touch, so one cut separates two. With sheet.spaced there's room to cut around each one.
 */
export const sheetLayout = (sticker, sheet) => {
  let best = null;
  for (const { bleed, gap, margin } of sheet.spaced ? SPACED : JOINED) {
    const between = sheet.spaced ? 2 * bleed + gap : 0; // from one cut line to the next sticker's
    for (const [w, h] of [[sheet.w, sheet.h], [sheet.h, sheet.w]]) {
      const fit = (length, size) => Math.floor((length - 2 * (margin + bleed) + between) / (size + between) + 1e-9);
      const cols = fit(w, sticker.w), rows = fit(h, sticker.h);
      if (cols > 0 && rows > 0 && cols * rows > (best?.perSheet ?? 0)) best = { w, h, bleed, gap, between, cols, rows, perSheet: cols * rows };
    }
  }
  return best;
};
