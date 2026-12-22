// Draws the ticket stickers and saves them as outlines in src/app/features/parking/stickerDesigns.json.
// Run only after changing a design:
//   mkdir /tmp/art && cd /tmp/art && npm i opentype.js@1.3.4 @fontsource/archivo
//   node <repo>/scripts/sticker-art/generate.mjs /tmp/art
// Text becomes shapes, so browsers and printers never need the font (Archivo, SIL Open Font License).
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const deps = process.argv[2];
if (!deps) throw new Error("Pass the folder that has opentype.js and @fontsource/archivo installed");
const opentype = createRequire(join(deps, "x.js"))("opentype.js");
const font = (w) => opentype.loadSync(join(deps, `node_modules/@fontsource/archivo/files/archivo-latin-${w}-normal.woff`));
const BLACK = font(900);
const BOLD = font(700);

const INK = { rgb: "#071421", cmyk: [0, 0, 0, 1] }; // pure black ink in print, so edges stay sharp
const WHITE = { rgb: "#ffffff", cmyk: [0, 0, 0, 0] };
const n = (v) => Number(v.toFixed(2));

/** A line of text as an SVG path. `spacing` is letter spacing in em. Returns the drawn width too. */
const text = (str, x, baseline, size, { f = BLACK, spacing = -0.03, anchor = "start" } = {}) => {
  const k = size / f.unitsPerEm;
  const glyphs = f.stringToGlyphs(str);
  let pen = 0;
  const placed = glyphs.map((g, i) => {
    const at = pen;
    pen += g.advanceWidth * k + (i < glyphs.length - 1 ? f.getKerningValue(g, glyphs[i + 1]) * k + spacing * size : 0);
    return [g, at];
  });
  const start = anchor === "middle" ? x - pen / 2 : x;
  const d = placed.map(([g, at]) => g.getPath(start + at, baseline, size).toPathData(1)).join("");
  return { d, right: start + pen };
};
const lines = (rows, x, baseline, size, step, opts) => {
  const drawn = rows.map((r, i) => text(r, x, baseline + i * step, size, opts));
  return { d: drawn.map((r) => r.d).join(""), right: Math.max(...drawn.map((r) => r.right)) };
};
const rect = (x, y, w, h, r) =>
  `M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + h - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + h}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + h - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`;
const circle = (x, y, r) => `M${x - r} ${y}A${r} ${r} 0 1 0 ${x + r} ${y}A${r} ${r} 0 1 0 ${x - r} ${y}Z`;
/** Half ring that carries the frame around a notch, staying inside the sticker. */
const rim = (x, y, r, R, up) =>
  `M${x - R} ${y}A${R} ${R} 0 0 ${up} ${x + R} ${y}H${x + r}A${r} ${r} 0 0 ${1 - up} ${x - r} ${y}Z`;
/** Ticket outline with a notch in the top and bottom edges (car) at notch.x, or in the sides (bike) at notch.y. */
const ticket = (w, h, r, notch) =>
  notch.x !== undefined
    ? `M${r} 0H${notch.x - notch.r}A${notch.r} ${notch.r} 0 0 0 ${notch.x + notch.r} 0H${w - r}A${r} ${r} 0 0 1 ${w} ${r}V${h - r}A${r} ${r} 0 0 1 ${w - r} ${h}H${notch.x + notch.r}A${notch.r} ${notch.r} 0 0 0 ${notch.x - notch.r} ${h}H${r}A${r} ${r} 0 0 1 0 ${h - r}V${r}A${r} ${r} 0 0 1 ${r} 0Z`
    : `M${r} 0H${w - r}A${r} ${r} 0 0 1 ${w} ${r}V${notch.y - notch.r}A${notch.r} ${notch.r} 0 0 0 ${w} ${notch.y + notch.r}V${h - r}A${r} ${r} 0 0 1 ${w - r} ${h}H${r}A${r} ${r} 0 0 1 0 ${h - r}V${notch.y + notch.r}A${notch.r} ${notch.r} 0 0 0 0 ${notch.y - notch.r}V${r}A${r} ${r} 0 0 1 ${r} 0Z`;
const dashes = (from, to, at, thick, vertical) => {
  const len = 20, gap = 14;
  let d = "";
  const count = Math.floor((to - from + gap) / (len + gap));
  const first = from + (to - from - (count * (len + gap) - gap)) / 2;
  for (let i = 0; i < count; i++) {
    const p = n(first + i * (len + gap));
    d += vertical ? `M${at} ${p}h${thick}v${len}h${-thick}Z` : `M${p} ${at}h${len}v${thick}h${-len}Z`;
  }
  return d;
};

const LIMIT = 1452; // nothing may be drawn closer to the right edge than this
const car = ({ label, note, bg, ink, tear, head, cta, frame }) => {
  const W = 1500, H = 900, r = 64, notch = { x: 902, r: 44 };
  const h = lines(head, 960, 178, 140, 137);
  const c = lines(cta, 962, 690, 62, 64, { spacing: -0.015 });
  const b = lines(["TheRichLifePlan", "richlifetools.com"], 1032, 810, 29, 33, { f: BOLD, spacing: 0 });
  for (const [what, t] of [["headline", h], ["action", c], ["brand", b]])
    if (t.right > LIMIT) throw new Error(`${label}: ${what} is too wide (${Math.round(t.right)})`);
  const shapes = [];
  if (frame) {
    // White ticket inside a frame. The frame is 1.5 mm wide, so a small cutting error doesn't show.
    shapes.push({ d: rect(24, 24, W - 48, H - 48, r - 24), fill: WHITE });
    shapes.push({ d: rim(notch.x, 0, notch.r, notch.r + 24, 0) + rim(notch.x, H, notch.r, notch.r + 24, 1), fill: bg });
  } else {
    shapes.push({ d: rect(52, 52, 796, 796, 30), fill: WHITE });
  }
  shapes.push({ d: dashes(78, H - 78, notch.x - 4.5, 9, true), fill: tear });
  shapes.push({ d: h.d + c.d + b.d, fill: ink });
  return {
    label, note, mm: { w: 95, h: 57 }, w: W, h: H, bg,
    outline: ticket(W, H, r, notch),
    notches: [0, H].map((y) => circle(notch.x, y, notch.r)).join(""),
    shapes, qr: { x: 110, y: 110, size: 680, color: INK }, logo: { x: 962, y: 786, size: 56 },
  };
};
const bike = () => {
  const W = 750, H = 1050, r = 54, notch = { y: 756, r: 34 };
  const t = lines(["Parking or help?", "Scan to reach me"], W / 2, 856, 70, 74, { spacing: -0.02, anchor: "middle" });
  const b = text("TheRichLifePlan · richlifetools.com", 0, 1004, 27, { f: BOLD, spacing: 0 });
  const logo = 40, gap = 12, left = (W - (logo + gap + b.right)) / 2;
  const brand = text("TheRichLifePlan · richlifetools.com", left + logo + gap, 1004, 27, { f: BOLD, spacing: 0 });
  if (t.right > W - 36 || brand.right > W - 36) throw new Error("bike: text is too wide");
  return {
    label: "Bike", note: "Small, for bikes and scooters", mm: { w: 45, h: 63 }, w: W, h: H,
    bg: { rgb: "#ff5a1f", cmyk: [0, 0.74, 0.92, 0] },
    outline: ticket(W, H, r, notch),
    notches: [0, W].map((x) => circle(x, notch.y, notch.r)).join(""),
    shapes: [
      { d: rect(36, 36, 678, 678, 30), fill: WHITE },
      { d: dashes(52, W - 52, notch.y - 3.5, 7, false), fill: INK },
      { d: t.d + brand.d, fill: INK },
    ],
    qr: { x: 82, y: 82, size: 586, color: INK }, logo: { x: n(left), y: 974, size: logo },
  };
};

const designs = {
  lime: car({ label: "Lime", note: "Brightest, easiest to spot", bg: { rgb: "#c6f432", cmyk: [0.27, 0, 0.93, 0] }, ink: INK, tear: INK, head: ["Am I in", "your", "way?"], cta: ["Scan to", "reach me"] }),
  white: car({ label: "White", note: "Least ink for home printing", bg: INK, ink: INK, tear: INK, head: ["Need", "me to", "move?"], cta: ["Scan to", "reach me"], frame: true }),
  green: car({ label: "Green", note: "Friendly, in our brand colour", bg: { rgb: "#006b3f", cmyk: [0.92, 0.3, 0.9, 0.2] }, ink: WHITE, tear: { rgb: "#8fe3b8", cmyk: [0.42, 0, 0.36, 0] }, head: ["Did I", "park", "badly?"], cta: ["Scan and", "tell me"] }),
  bike: bike(),
};
const logo = readFileSync(join(here, "logo.png")).toString("base64");
const out = join(here, "../../src/app/features/parking/stickerDesigns.json");
writeFileSync(out, JSON.stringify({ logo, designs }) + "\n");
console.log(`Saved ${out}: ${Object.keys(designs).join(", ")}`);
