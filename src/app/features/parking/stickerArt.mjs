// Turns a sticker design and its link into an SVG preview or a print-ready PDF.
// Everything is vector, so print is sharp at any resolution. Used by the website and by
// tags-worker/scripts/create-batch.mjs, so libraries are passed in instead of imported.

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

export const stickerSvg = (QRCode, { logo, designs }, theme, url) => {
  const a = designs[theme];
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${a.mm.w}mm" height="${a.mm.h}mm" viewBox="0 0 ${a.w} ${a.h}">` +
    `<path d="${a.outline}" fill="${a.bg.rgb}"/>` +
    a.shapes.map((s) => `<path d="${s.d}" fill="${s.fill.rgb}"/>`).join("") +
    `<path d="${a.notches}" fill="#fff"/>` +
    `<path d="${qrPath(QRCode, url, a.qr)}" fill="${a.qr.color.rgb}"/>` +
    `<image href="data:image/png;base64,${logo}" x="${a.logo.x}" y="${a.logo.y}" width="${a.logo.size}" height="${a.logo.size}"/></svg>`
  );
};

/**
 * mode "home": A4 pages at actual size, several stickers per page, RGB for office and home printers.
 * mode "shop": one sticker per page at exact size with 3 mm bleed, trim marks set, CMYK with black QR.
 */
export const stickersPdf = async ({ QRCode, PDFLib }, { logo, designs }, stickers, theme, mode) => {
  const { PDFDocument, StandardFonts, rgb, cmyk } = PDFLib;
  const a = designs[theme];
  const shop = mode === "shop";
  const doc = await PDFDocument.create();
  doc.setTitle(`Smart Parking Stickers (${a.label}, ${a.mm.w} x ${a.mm.h} mm)`);
  const hex = (h) => rgb(...[1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255));
  const color = (c) => (shop ? cmyk(...c.cmyk) : hex(c.rgb));
  const scale = (a.mm.w / a.w) * PT;

  // The artwork is stored once in the file and reused, so 500 stickers stay a small, quick PDF.
  const box = shop ? BLEED * PT : 0;
  const artW = a.mm.w * PT + 2 * box;
  const artH = a.mm.h * PT + 2 * box;
  const artDoc = await PDFDocument.create();
  const artPage = artDoc.addPage([artW, artH]);
  const paint = (page, d, left, top, fill) => page.drawSvgPath(d, { x: left, y: top, scale, color: color(fill), borderWidth: 0 });
  if (shop) artPage.drawRectangle({ x: 0, y: 0, width: artW, height: artH, color: color(a.bg) });
  else paint(artPage, a.outline, 0, artH, a.bg);
  a.shapes.forEach((s) => paint(artPage, s.d, box, artH - box, s.fill));
  if (shop) paint(artPage, a.notches, box, artH - box, { rgb: "#ffffff", cmyk: [0, 0, 0, 0] });
  const logoSize = a.logo.size * scale;
  artPage.drawImage(await artDoc.embedPng(logo), { x: box + a.logo.x * scale, y: artH - box - a.logo.y * scale - logoSize, width: logoSize, height: logoSize });
  const [art] = await doc.embedPdf(await artDoc.save());

  /** Draws one sticker with its top-left corner at (left, top) in points, measured from the page bottom. */
  const draw = (page, left, top, url) => {
    page.drawPage(art, { x: left - box, y: top + box - artH, width: artW, height: artH });
    paint(page, qrPath(QRCode, url, a.qr), left, top, a.qr.color);
  };

  if (shop) {
    const w = a.mm.w * PT, h = a.mm.h * PT, b = BLEED * PT;
    for (const s of stickers) {
      const page = doc.addPage([w + 2 * b, h + 2 * b]);
      page.setBleedBox(0, 0, w + 2 * b, h + 2 * b);
      page.setTrimBox(b, b, w, h);
      draw(page, b, b + h, s.url);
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
      draw(page, x * PT, (A4.h - y) * PT, s.url);
    });
    page.drawText("Print at 100% (actual size), not \"fit to page\". Check: this line is 50 mm.", { x: x0 * PT, y: 7 * PT, size: 8, font, color: grey });
    page.drawRectangle({ x: x0 * PT, y: 5 * PT, width: 50 * PT, height: 0.8, color: grey });
  }
  return doc.save();
};
