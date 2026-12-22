#!/usr/bin/env node
// Creates a batch of printed-stock stickers (not activated yet) and the files to print them.
//
//   node scripts/create-batch.mjs --count 100 --name "Amazon Jan 2027" --channel amazon --remote
//
// Options:
//   --count     how many stickers (1-1000)                         required
//   --name      batch name you'll recognise later                    required
//   --channel   where they'll be sold: website, amazon, shop, society…   default: website
//   --theme     lime | white | green | bike                          default: lime
//   --remote    write to the live database (default is your local test database)
//   --base-url  link printed in the QR                               default: https://tag.richlifetools.com
//   --out       folder for the print files                           default: ./batches
//
// Output in <out>/<batch-id>/:
//   print-shop.pdf   one finished sticker per page, exact size, 3 mm bleed, CMYK. Send this to a print shop.
//   print-A4.pdf     the same stickers on A4 pages, for a test on your own printer
//   stickers.csv     sticker IDs and links
import { execFileSync } from "node:child_process";
import { randomInt } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import * as PDFLib from "pdf-lib";
import QRCode from "qrcode";
import { stickersPdf } from "../../src/app/features/parking/stickerArt.mjs";

const { values: args } = parseArgs({
  options: {
    count: { type: "string" },
    name: { type: "string" },
    channel: { type: "string", default: "website" },
    theme: { type: "string", default: "lime" },
    remote: { type: "boolean", default: false },
    "base-url": { type: "string", default: "https://tag.richlifetools.com" },
    out: { type: "string", default: "./batches" },
  },
});

const count = Number(args.count);
if (!Number.isInteger(count) || count < 1 || count > 1000) throw new Error("--count must be a whole number from 1 to 1000");
if (!args.name?.trim()) throw new Error("--name is required");
const art = JSON.parse(readFileSync(new URL("../../src/app/features/parking/stickerDesigns.json", import.meta.url), "utf8"));
if (!Object.keys(art.designs).includes(args.theme)) throw new Error(`--theme must be one of: ${Object.keys(art.designs).join(", ")}`);
const baseUrl = args["base-url"].replace(/\/+$/, "");

const ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz"; // same as src/util.ts
const newId = () => Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
const ids = new Set();
while (ids.size < count) ids.add(newId());

const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
const batchId = `b_${stamp}_${newId().slice(0, 5)}`;
const q = (v) => `'${String(v).replace(/'/g, "''")}'`;
const now = Date.now();

const sql = [
  `INSERT INTO batches (id, name, channel, theme, quantity, created_at) VALUES (${q(batchId)}, ${q(args.name.trim())}, ${q(args.channel.trim())}, ${q(args.theme)}, ${count}, ${now});`,
  ...[...ids].map((id) => `INSERT INTO tags (id, batch_id, theme, created_at, updated_at) VALUES (${q(id)}, ${q(batchId)}, ${q(args.theme)}, ${now}, ${now});`),
].join("\n");

const dir = join(args.out, batchId);
mkdirSync(dir, { recursive: true });
const sqlFile = join(dir, "batch.sql");
writeFileSync(sqlFile, sql);

// Save to the database first. If an ID already exists the whole file fails, nothing is half-written,
// and you can simply run the command again.
execFileSync("npx", ["wrangler", "d1", "execute", "richlifetools-tags", ...(args.remote ? ["--remote", "--env="] : ["--local", "--env", "local"]), `--file=${sqlFile}`, "--yes"], {
  stdio: "inherit",
});

const stickers = [...ids].map((id) => ({ id, url: `${baseUrl}/${id}` }));
writeFileSync(join(dir, "stickers.csv"), ["sticker_id,scan_url", ...stickers.map((s) => `${s.id},${s.url}`)].join("\n") + "\n");
writeFileSync(join(dir, "print-shop.pdf"), await stickersPdf({ QRCode, PDFLib }, art, stickers, args.theme, "shop"));
writeFileSync(join(dir, "print-A4.pdf"), await stickersPdf({ QRCode, PDFLib }, art, stickers, args.theme, "home"));

const { w, h } = art.designs[args.theme].mm;
console.log(`\nBatch ${batchId}: ${count} ${args.theme} stickers (${args.remote ? "LIVE" : "local test"} database)`);
console.log(`Files in ${dir}: print-shop.pdf, print-A4.pdf, stickers.csv`);
console.log(`Send print-shop.pdf to your printer: ${w} x ${h} mm, 3 mm bleed, waterproof vinyl. Every page has a different QR.`);
