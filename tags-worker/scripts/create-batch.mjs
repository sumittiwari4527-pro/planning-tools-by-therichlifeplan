#!/usr/bin/env node
// Creates a batch of printed-stock stickers (not activated yet) and the files to print them.
//
//   node scripts/create-batch.mjs --count 100 --name "Amazon Jan 2027" --channel amazon --remote
//
// Options:
//   --count     how many stickers (1-1000)                         required
//   --name      batch name you'll recognise later                    required
//   --channel   where they'll be sold: website, amazon, shop, society…   default: website
//   --theme     dark | light | physical                              default: physical
//   --remote    write to the live database (default is your local test database)
//   --base-url  link printed in the QR                               default: https://tag.richlifetools.com
//   --out       folder for the print files                           default: ./batches
//
// Output in <out>/<batch-id>/: stickers.csv, qr/<id>.svg, print-sheet.html
import { execFileSync } from "node:child_process";
import { randomInt } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import QRCode from "qrcode";

const { values: args } = parseArgs({
  options: {
    count: { type: "string" },
    name: { type: "string" },
    channel: { type: "string", default: "website" },
    theme: { type: "string", default: "physical" },
    remote: { type: "boolean", default: false },
    "base-url": { type: "string", default: "https://tag.richlifetools.com" },
    out: { type: "string", default: "./batches" },
  },
});

const count = Number(args.count);
if (!Number.isInteger(count) || count < 1 || count > 1000) throw new Error("--count must be a whole number from 1 to 1000");
if (!args.name?.trim()) throw new Error("--name is required");
if (!["dark", "light", "physical"].includes(args.theme)) throw new Error("--theme must be dark, light or physical");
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
mkdirSync(join(dir, "qr"), { recursive: true });
const sqlFile = join(dir, "batch.sql");
writeFileSync(sqlFile, sql);

// Save to the database first. If an ID already exists the whole file fails, nothing is half-written,
// and you can simply run the command again.
execFileSync("npx", ["wrangler", "d1", "execute", "richlifetools-tags", ...(args.remote ? ["--remote", "--env="] : ["--local", "--env", "local"]), `--file=${sqlFile}`, "--yes"], {
  stdio: "inherit",
});

const rows = ["sticker_id,scan_url"];
const cells = [];
for (const id of ids) {
  const url = `${baseUrl}/${id}`;
  rows.push(`${id},${url}`);
  const svg = await QRCode.toString(url, { type: "svg", errorCorrectionLevel: "H", margin: 2 });
  writeFileSync(join(dir, "qr", `${id}.svg`), svg);
  cells.push(`<div class="cell">${svg}<div class="t">SCAN TO CONTACT OWNER</div><div class="id">${id}</div></div>`);
}
writeFileSync(join(dir, "stickers.csv"), rows.join("\n") + "\n");
writeFileSync(
  join(dir, "print-sheet.html"),
  `<!doctype html><meta charset="utf-8"><title>${args.name} – ${batchId}</title>
<style>@page{size:A4;margin:10mm}body{font-family:Arial,sans-serif;margin:0}
.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:6mm}
.cell{border:1px dashed #bbb;border-radius:4mm;padding:3mm;text-align:center;break-inside:avoid}
.cell svg{width:100%;height:auto}.t{font-weight:800;font-size:9pt;margin-top:1mm}.id{font-family:monospace;font-size:8pt;color:#555}
h1{font-size:12pt}</style>
<h1>${args.name} · ${batchId} · ${count} stickers · Activate before sticking: scan, sign in with Google, add vehicle details.</h1>
<div class="grid">${cells.join("")}</div>`
);

console.log(`\nBatch ${batchId}: ${count} stickers (${args.remote ? "LIVE" : "local test"} database)`);
console.log(`Files: ${dir}/stickers.csv, ${dir}/qr/, ${dir}/print-sheet.html`);
console.log("Give stickers.csv to your printer for variable-data QR printing, or print print-sheet.html for a small test run.");
