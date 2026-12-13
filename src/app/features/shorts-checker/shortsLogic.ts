export type Label = "yes" | "no" | null;

export interface ShortRow {
  id: number;
  title: string;
  views: number | null;
  label: Label;
}

export interface ShortsAnalysis {
  count: number;
  labelled: number;
  median: number | null;
  yesMedian: number | null;
  noMedian: number | null;
  yesCount: number;
  noCount: number;
  gap: number | null;
  yesShare: number | null;
  over1k: number;
  over1kYes: number;
  under1kShare: number | null;
  verdict: { tone: "good" | "bad" | "neutral"; title: string; text: string };
}

export function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Parses "3,868", "3.8K", "1.2M", "19K views" into a number. */
export function parseViews(raw: string): number | null {
  const m = raw.trim().toLowerCase().replace(/views?$/, "").trim().match(/^([\d.,]+)\s*([km])?$/);
  if (!m) return null;
  const base = parseFloat(m[1].replace(/,/g, ""));
  if (!isFinite(base)) return null;
  const mult = m[2] === "k" ? 1_000 : m[2] === "m" ? 1_000_000 : 1;
  return Math.round(base * mult);
}

const VIEWS_AT_END = /^(.*?)[\s,;:|\t-]+([\d.,]+\s*[kKmM]?)\s*(views?)?\s*$/;
const VIEWS_ONLY = /^([\d.,]+\s*[kKmM]?)\s*(views?)?\s*$/i;

/**
 * Best-effort parser for text pasted from YouTube Studio, the channel's Shorts tab, or a spreadsheet.
 * Handles "Title<TAB>1234", "Title, 1.2K views", and a title line followed by a "3.8K views" line.
 */
export function parsePasted(text: string): Array<{ title: string; views: number }> {
  const out: Array<{ title: string; views: number }> = [];
  let pendingTitle = "";
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const only = line.match(VIEWS_ONLY);
    if (only) {
      const v = parseViews(only[1]);
      if (v !== null && pendingTitle) { out.push({ title: pendingTitle, views: v }); pendingTitle = ""; }
      continue;
    }
    const cells = line.split("\t").map((c) => c.trim()).filter(Boolean);
    if (cells.length > 1) {
      const numIdx = cells.findIndex((c, i) => i > 0 && parseViews(c) !== null);
      if (numIdx > 0) { out.push({ title: cells[0], views: parseViews(cells[numIdx])! }); pendingTitle = ""; continue; }
    }
    const end = line.match(VIEWS_AT_END);
    if (end && end[1].trim().length > 1 && parseViews(end[2]) !== null && (end[3] || /[,\t]/.test(line))) {
      out.push({ title: end[1].trim(), views: parseViews(end[2])! });
      pendingTitle = "";
      continue;
    }
    pendingTitle = line;
  }
  return out;
}

export function analyze(rows: ShortRow[]): ShortsAnalysis {
  const valid = rows.filter((r) => r.views !== null && r.views >= 0) as Array<ShortRow & { views: number }>;
  const views = valid.map((r) => r.views);
  const yes = valid.filter((r) => r.label === "yes").map((r) => r.views);
  const no = valid.filter((r) => r.label === "no").map((r) => r.views);
  const total = views.reduce((a, b) => a + b, 0);
  const yesMedian = median(yes);
  const noMedian = median(no);
  const gap = yesMedian !== null && noMedian !== null ? yesMedian / Math.max(noMedian, 1) : null;
  const over1k = valid.filter((r) => r.views >= 1000);

  let verdict: ShortsAnalysis["verdict"];
  if (valid.length < 5) {
    verdict = { tone: "neutral", title: "Add a few more Shorts", text: "Add at least 5 Shorts with their views to see your normal." };
  } else if (yes.length < 3 || no.length < 3) {
    verdict = { tone: "neutral", title: "Label your Shorts", text: "Mark at least 3 Shorts as Yes and 3 as No, so the two groups can be compared." };
  } else if (gap !== null && gap >= 2) {
    verdict = { tone: "good", title: `Your useful Shorts get ${gap.toFixed(1)}x the views`, text: "Your audience rewards Shorts that give them one specific, useful thing. Make three more like your best Yes Short, and stop the ones that keep landing below your normal." };
  } else if (gap !== null && gap <= 0.5) {
    verdict = { tone: "bad", title: "Your No Shorts do better", text: "On your channel, personal Shorts beat useful ones. Look at what your best No Shorts share, and make more of exactly that." };
  } else {
    verdict = { tone: "neutral", title: "No clear gap yet", text: "The two groups perform about the same. Add more Shorts, or try a sharper label: did it solve one specific problem in the first seconds?" };
  }

  return {
    count: valid.length,
    labelled: yes.length + no.length,
    median: median(views),
    yesMedian,
    noMedian,
    yesCount: yes.length,
    noCount: no.length,
    gap,
    yesShare: total > 0 && yes.length ? yes.reduce((a, b) => a + b, 0) / total : null,
    over1k: over1k.length,
    over1kYes: over1k.filter((r) => r.label === "yes").length,
    under1kShare: valid.length ? (valid.length - over1k.length) / valid.length : null,
    verdict,
  };
}

export function toCsv(rows: ShortRow[], normal: number | null): string {
  const esc = (s: string) => `"${s.replace(/"/g, '""')}"`;
  const lines = [["Short title", "Views", "Gave one useful thing?", "vs your median"].join(",")];
  for (const r of rows) {
    if (r.views === null && !r.title) continue;
    const vs = r.views === null || normal === null ? "" : r.views > normal ? "Above" : r.views < normal ? "Below" : "At median";
    lines.push([esc(r.title), r.views ?? "", r.label === "yes" ? "Yes" : r.label === "no" ? "No" : "", vs].join(","));
  }
  return lines.join("\n");
}
