// Turns a sticker design and its link into an SVG preview or a print-ready PDF.
// Everything is vector, so print is sharp at any resolution. Used by the website and by
// tags-worker/scripts/create-batch.mjs, so libraries are passed in instead of imported.

import { sheetLayout } from "./stickerSheet.mjs";

const PT = 72 / 25.4; // PDF points per mm
const A4 = { w: 210, h: 297 };
const BLEED = 3; // mm of extra colour around print-shop stickers

/** QR as one path of row runs, in design units. Level Q survives scratches and keeps the squares large. */
export const qrPath = (QRCode, url, { x, y, size }) => {
  const { modules } = QRCode.create(url, { errorCorrectionLevel: "Q" });
  const n = modules.size;
  const u = size / n;
  const f = (v) => Number(v.toFixed(3));
  let d = "";
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      if (!modules.get(row, col)) continue;
      const from = col;
      while (col + 1 < n && modules.get(row, col + 1)) col++;
      const w = f((col - from + 1) * u);
      const h = f(u + (row < n - 1 ? 0.25 : 0)); // tiny overlap, so no hairlines show between rows
      d += `M${f(x + from * u)} ${f(y + row * u)}h${w}v${h}h${-w}Z`;
    }
  }
  return d;
};

/** 31 → "0031", 12345 → "12345" */
export const stickerNumber = (n) => String(n).padStart(4, "0");

/** The small stock number as one path, in design units. Outlines, so a print shop never needs the font. */
const numberPath = ({ width, d }, spot, n) => {
  const text = stickerNumber(n);
  const u = spot.size / 1000;
  const left = spot.align === "right" ? spot.x - text.length * width * u : spot.x;
  const f = (v) => Number(v.toFixed(2));
  return [...text]
    .map((digit, i) => d[digit].replace(/(-?\d+) (-?\d+)/g, (_, x, y) => `${f(left + (i * width + Number(x)) * u)} ${f(spot.y + Number(y) * u)}`))
    .join("");
};
/** On some designs the brand line moves a little to make room for the number. */
const brandShift = (a, numbered) => (numbered && a.number.brandShift) || 0;

/** number is only for stickers printed in bulk. Leave it out for stickers bought on the website. */
export const stickerSvg = (QRCode, { logo, designs, digits }, theme, url, number) => {
  const a = designs[theme];
  const shift = brandShift(a, number);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${a.mm.w}mm" height="${a.mm.h}mm" viewBox="0 0 ${a.w} ${a.h}">` +
    `<path d="${a.outline}" fill="${a.bg.rgb}"/>` +
    a.shapes.map((s) => `<path d="${s.d}" fill="${s.fill.rgb}"${s.brand && shift ? ` transform="translate(${shift} 0)"` : ""}/>`).join("") +
    `<path d="${a.notches}" fill="#fff"/>` +
    `<path d="${qrPath(QRCode, url, a.qr)}" fill="${a.qr.color.rgb}"/>` +
    (number ? `<path d="${numberPath(digits, a.number, number)}" fill="${a.number.fill.rgb}"/>` : "") +
    `<image href="data:image/png;base64,${logo}" x="${a.logo.x + shift}" y="${a.logo.y}" width="${a.logo.size}" height="${a.logo.size}"/></svg>`
  );
};

/**
 * mode "sheet": as many as fit on one print-shop sheet, with cut marks, CMYK. They touch, or have white space between them (sheet.spaced).
 * mode "home": A4 pages at actual size, several stickers per page, RGB for office and home printers.
 * mode "shop": one sticker per page at exact size with 3 mm bleed, trim marks set, CMYK with black QR.
 */
export const stickersPdf = async ({ QRCode, PDFLib }, { logo, designs, digits }, stickers, theme, mode, sheet) => {
  const { PDFDocument, StandardFonts, rgb, cmyk } = PDFLib;
  const a = designs[theme];
  const shop = mode !== "home"; // ink colours, and colour past the cut line
  const layout = mode === "sheet" ? sheetLayout(a.mm, sheet) : null;
  if (mode === "sheet" && !layout) throw new Error("No sticker fits on that sheet");
  const bleed = layout?.bleed ?? BLEED;
  const shift = brandShift(a, stickers.some((s) => s.number));
  const doc = await PDFDocument.create();
  doc.setTitle(`Smart Parking Stickers (${a.label}, ${a.mm.w} x ${a.mm.h} mm)`);
  const hex = (h) => rgb(...[1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255));
  const color = (c) => (shop ? cmyk(...c.cmyk) : hex(c.rgb));
  const scale = (a.mm.w / a.w) * PT;

  // The artwork is stored once in the file and reused, so 500 stickers stay a small, quick PDF.
  const box = shop ? bleed * PT : 0;
  const artW = a.mm.w * PT + 2 * box;
  const artH = a.mm.h * PT + 2 * box;
  const artDoc = await PDFDocument.create();
  const artPage = artDoc.addPage([artW, artH]);
  const paint = (page, d, left, top, fill) => page.drawSvgPath(d, { x: left, y: top, scale, color: color(fill), borderWidth: 0 });
  if (shop) artPage.drawRectangle({ x: 0, y: 0, width: artW, height: artH, color: color(a.bg) });
  else paint(artPage, a.outline, 0, artH, a.bg);
  a.shapes.forEach((s) => paint(artPage, s.d, box + (s.brand ? shift * scale : 0), artH - box, s.fill));
  if (shop) paint(artPage, a.notches, box, artH - box, { rgb: "#ffffff", cmyk: [0, 0, 0, 0] });
  const logoSize = a.logo.size * scale;
  artPage.drawImage(await artDoc.embedPng(logo), { x: box + (a.logo.x + shift) * scale, y: artH - box - a.logo.y * scale - logoSize, width: logoSize, height: logoSize });
  const artSource = await PDFDocument.load(await artDoc.save());
  const [art] = await doc.embedPdf(artSource);

  /** What differs on each sticker: its QR and number. */
  const printOn = (page, left, top, { url, number }) => {
    paint(page, qrPath(QRCode, url, a.qr), left, top, a.qr.color);
    if (number) paint(page, numberPath(digits, a.number, number), left, top, a.number.fill);
  };
  /** Draws one sticker with its top-left corner at (left, top) in points, measured from the page bottom. */
  const draw = (page, left, top, sticker) => {
    page.drawPage(art, { x: left - box, y: top + box - artH, width: artW, height: artH });
    printOn(page, left, top, sticker);
  };

  if (layout) {
    const { cols, rows, perSheet, gap, between } = layout;
    const { w, h } = a.mm;
    const stepX = w + between, stepY = h + between;
    const x0 = (layout.w - cols * stepX + between) / 2, y0 = (layout.h - rows * stepY + between) / 2;
    // The same artwork cut to the exact size, so a sticker never covers the edge of the one next to it.
    const exact = await doc.embedPage(artSource.getPage(0), { left: box, bottom: box, right: artW - box, top: artH - box });
    const black = cmyk(0, 0, 0, 1);
    for (let i = 0; i < stickers.length; i += perSheet) {
      const page = doc.addPage([layout.w * PT, layout.h * PT]);
      const line = (x, y, lw, lh) => page.drawRectangle({ x: (x - (lw ? 0 : 0.06)) * PT, y: (layout.h - y - lh - (lh ? 0 : 0.06)) * PT, width: (lw || 0.12) * PT, height: (lh || 0.12) * PT, color: black });
      const placed = stickers.slice(i, i + perSheet).map((s, k) => ({ s, left: (x0 + (k % cols) * stepX) * PT, top: (layout.h - y0 - Math.floor(k / cols) * stepY) * PT }));
      placed.forEach(({ left, top }) => page.drawPage(art, { x: left - box, y: top + box - artH, width: artW, height: artH }));
      placed.forEach(({ s, left, top }) => {
        page.drawPage(exact, { x: left, y: top - h * PT, width: w * PT, height: h * PT });
        printOn(page, left, top, s);
      });
      if (between) {
        // Marks around every sticker, in the white space only. Marks of neighbours meet in the middle.
        placed.forEach((_, k) => {
          const col = k % cols, row = Math.floor(k / cols);
          const x = x0 + col * stepX, y = y0 + row * stepY;
          const mark = (outer) => (outer ? 3 : gap / 2);
          for (const cx of [x, x + w]) {
            line(cx, y - bleed - mark(!row), 0, mark(!row));
            line(cx, y + h + bleed, 0, mark(row === rows - 1));
          }
          for (const cy of [y, y + h]) {
            line(x - bleed - mark(!col), cy, mark(!col), 0);
            line(x + w + bleed, cy, mark(col === cols - 1), 0);
          }
        });
        continue;
      }
      // One mark at each end of every cut, outside the stickers.
      const usedCols = Math.min(cols, placed.length), usedRows = Math.ceil(placed.length / cols);
      const right = x0 + usedCols * w, bottom = y0 + usedRows * h, mark = 4;
      for (let c = 0; c <= usedCols; c++) {
        line(x0 + c * w, y0 - bleed - mark, 0, mark);
        line(x0 + c * w, bottom + bleed, 0, mark);
      }
      for (let r = 0; r <= usedRows; r++) {
        line(x0 - bleed - mark, y0 + r * h, mark, 0);
        line(right + bleed, y0 + r * h, mark, 0);
      }
    }
    return doc.save();
  }

  if (shop) {
    const w = a.mm.w * PT, h = a.mm.h * PT, b = BLEED * PT;
    for (const s of stickers) {
      const page = doc.addPage([w + 2 * b, h + 2 * b]);
      page.setBleedBox(0, 0, w + 2 * b, h + 2 * b);
      page.setTrimBox(b, b, w, h);
      draw(page, b, b + h, s);
    }
    return doc.save();
  }

  const font = await doc.embedFont(StandardFonts.Helvetica);
  const gap = 4, margin = 8, foot = 14;
  const cols = Math.floor((A4.w - 2 * margin + gap) / (a.mm.w + gap));
  const rows = Math.floor((A4.h - margin - foot + gap) / (a.mm.h + gap));
  const perPage = cols * rows;
  const x0 = (A4.w - (cols * a.mm.w + (cols - 1) * gap)) / 2;
  const grey = rgb(0.35, 0.35, 0.35);
  for (let i = 0; i < stickers.length; i += perPage) {
    const page = doc.addPage([A4.w * PT, A4.h * PT]);
    stickers.slice(i, i + perPage).forEach((s, k) => {
      const x = x0 + (k % cols) * (a.mm.w + gap);
      const y = margin + Math.floor(k / cols) * (a.mm.h + gap);
      draw(page, x * PT, (A4.h - y) * PT, s);
    });
    page.drawText("Print at 100% (actual size), not \"fit to page\". Check: this line is 50 mm.", { x: x0 * PT, y: 7 * PT, size: 8, font, color: grey });
    page.drawRectangle({ x: x0 * PT, y: 5 * PT, width: 50 * PT, height: 0.8, color: grey });
  }
  return doc.save();
};
