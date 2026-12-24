import { useEffect, useMemo, useState } from "react";
import { Download, Printer, Settings2 } from "lucide-react";
import {
  buildStickerForUrl,
  downloadStickersPdf,
  isStickerTheme,
  isTicketDesign,
  stickerLabel,
  tagDashboardUrl,
  tagScanUrl,
  tagsEnabled,
  TAG_DESIGNS,
  TAG_MAX_QUANTITY,
  type StickerTheme,
} from "./tags";

const TAG_ID = /^[2-9a-hjkmnp-z]{8}$/;
const BATCH_MAX = 500; // same as the admin dashboard

/** Download page linked from the dashboard. One sticker: ?tag=k7x9m2qa&theme=lime. A whole order: ?tag=id1,id2,…
 * The admin dashboard uses #batch=1&theme=…&tag=…&no=… instead, because a long list doesn't fit in a normal link.
 * no= holds the small number printed on each bulk sticker, in the same order as the IDs. */
export function ParkingStickerDownloadPage() {
  const params = useMemo(() => new URLSearchParams(window.location.hash.includes("batch=1") ? window.location.hash.slice(1) : window.location.search), []);
  const isBatch = params.get("batch") === "1";
  const tagIds = useMemo(() => [...new Set((params.get("tag") || "").toLowerCase().split(",").filter(Boolean))], [params]);
  const tagId = tagIds[0] || "";
  const numbers = useMemo(() => (isBatch ? (params.get("no") || "").split(",").map((n) => Number(n) || undefined) : []), [params, isBatch]);
  const numbersOk = !params.get("no") || (numbers.length === tagIds.length && numbers.every((n) => n === undefined || (Number.isInteger(n) && n > 0)));
  const [ordered] = useState<StickerTheme>(() => {
    const wanted = params.get("theme") || "";
    return isStickerTheme(wanted) ? wanted : "lime";
  });
  // Someone with an older design can keep it or switch to a new one. The QR stays the same.
  const themes: StickerTheme[] = [...(isTicketDesign(ordered) ? [] : [ordered]), ...TAG_DESIGNS.map((d) => d.theme)];
  const [theme, setTheme] = useState<StickerTheme>(ordered);
  const [preview, setPreview] = useState("");
  const [saving, setSaving] = useState<"" | "home" | "shop">("");
  const [error, setError] = useState("");
  const valid = tagsEnabled() && numbersOk && tagIds.length > 0 && tagIds.length <= (isBatch ? BATCH_MAX : TAG_MAX_QUANTITY) && tagIds.every((id) => TAG_ID.test(id));

  useEffect(() => {
    if (!valid) return;
    let active = true;
    setPreview("");
    buildStickerForUrl(tagScanUrl(tagId), theme, numbers[0])
      .then((url) => active && setPreview(url))
      .catch(() => active && setError("We couldn't build the sticker. Please refresh the page."));
    return () => {
      active = false;
    };
  }, [tagId, theme, valid, numbers]);

  const download = async (mode: "home" | "shop") => {
    setSaving(mode);
    setError("");
    try {
      await downloadStickersPdf(tagIds.map((id, i) => ({ id, url: tagScanUrl(id), number: numbers[i] })), theme, mode);
    } catch (pdfError) {
      console.error("Couldn't build the PDF", pdfError);
      setError("We couldn't make the PDF. Please try again.");
    } finally {
      setSaving("");
    }
  };

  return (
    <div className="min-h-screen bg-[#f8f9fb] px-4 pb-16 pt-24">
      <main className="mx-auto max-w-2xl rounded-3xl border border-[#e4e8f0] bg-white p-6 text-center shadow-sm sm:p-10">
        <div className="text-xs font-mono uppercase tracking-widest text-[#008d50]">Smart Parking Sticker</div>
        <h1 className="mt-2 text-3xl font-bold tracking-tight text-[#0f1523]" style={{ fontFamily: "'Bricolage Grotesque', sans-serif" }}>
          {tagIds.length > 1 ? `Your ${tagIds.length} stickers` : "Download your sticker"}
        </h1>

        {!valid ? (
          <p className="mt-4 text-sm leading-6 text-[#6b7a99]">This download link isn't valid. Open it again from your sticker dashboard.</p>
        ) : (
          <>
            <p className="mt-3 text-sm leading-6 text-[#6b7a99]">
              {tagIds.length > 1 ? `Each sticker has its own QR${numbers.some(Boolean) ? " and a small number" : ""}. This is the first one.` : <>Sticker ID <b className="text-[#0f1523]">{tagId}</b>.</>} The QR never changes, so you can update your details in the dashboard without reprinting.
            </p>

            <div className="mt-6 inline-flex max-w-full flex-wrap justify-center rounded-2xl border border-[#dbe2ec] p-1">
              {themes.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTheme(t)}
                  className={`rounded-xl px-4 py-2 text-sm font-semibold ${theme === t ? "bg-[#071421] text-white" : "text-[#45516a]"}`}
                >
                  {stickerLabel(t)}
                </button>
              ))}
            </div>

            <div className="mt-6 rounded-2xl bg-[#f6f8fb] p-4">
              {preview ? (
                <img src={preview} alt="Your Smart Parking Sticker" className={`mx-auto w-full ${theme === "bike" ? "max-w-[240px]" : "max-w-lg"}`} />
              ) : (
                <div className="py-16 text-sm text-[#6b7a99]">{error || "Preparing your sticker…"}</div>
              )}
            </div>

            <div className="mt-6 flex flex-wrap justify-center gap-3">
              {error && preview && <p className="w-full text-sm text-red-700">{error}</p>}
              <button
                type="button"
                disabled={!preview || !!saving}
                onClick={() => download("home")}
                className="inline-flex items-center gap-2 rounded-2xl bg-[#071421] px-6 py-3.5 text-sm font-bold text-white disabled:opacity-50 cursor-pointer"
              >
                <Printer size={17} /> {saving === "home" ? "Making PDF…" : tagIds.length > 1 ? `Print all ${tagIds.length} at home (A4 PDF)` : "Print at home (A4 PDF)"}
              </button>
              {isTicketDesign(theme) && (
                <button
                  type="button"
                  disabled={!preview || !!saving}
                  onClick={() => download("shop")}
                  className="inline-flex items-center gap-2 rounded-2xl border border-[#dbe2ec] px-6 py-3.5 text-sm font-semibold text-[#33405a] disabled:opacity-50 cursor-pointer"
                >
                  <Download size={17} /> {saving === "shop" ? "Making PDF…" : "File for a print shop"}
                </button>
              )}
              <a
                href={isBatch ? tagDashboardUrl().replace(/dashboard$/, "admin/batches") : tagDashboardUrl()}
                className="inline-flex items-center gap-2 rounded-2xl border border-[#dbe2ec] px-6 py-3.5 text-sm font-semibold text-[#33405a]"
              >
                <Settings2 size={16} /> {isBatch ? "Back to batches" : "Back to dashboard"}
              </a>
            </div>
            <div className="mx-auto mt-6 grid max-w-lg gap-2 rounded-2xl bg-[#f6f8fb] p-4 text-left text-sm leading-6 text-[#45516a]">
              <p><b>At home:</b> choose 100% or "Actual size" in the print window, not "Fit to page". On plain paper, tape the sticker inside your windscreen facing out.</p>
              {isTicketDesign(theme) && <p><b>At a print shop:</b> the file is exact size ({TAG_DESIGNS.find((d) => d.theme === theme)?.size}) with 3 mm extra for cutting. Ask for waterproof vinyl.</p>}
            </div>
          </>
        )}
      </main>
    </div>
  );
}
