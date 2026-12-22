import { useEffect, useMemo, useState } from "react";
import { Download, Printer, Settings2 } from "lucide-react";
import type { ParkingTheme } from "./parking";
import { buildStickerForUrl, printStickers, tagDashboardUrl, tagScanUrl, tagsEnabled, TAG_MAX_QUANTITY } from "./tags";

const TAG_ID = /^[2-9a-hjkmnp-z]{8}$/;
const THEMES: ParkingTheme[] = ["dark", "light", "physical"];
const THEME_LABELS: Record<ParkingTheme, string> = { dark: "Dark", light: "Light", physical: "Print" };

/** Download page linked from the dashboard. One sticker: ?tag=k7x9m2qa&theme=dark. A whole order: ?tag=id1,id2,… */
export function ParkingStickerDownloadPage() {
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const tagIds = useMemo(() => [...new Set((params.get("tag") || "").toLowerCase().split(",").filter(Boolean))], [params]);
  const tagId = tagIds[0] || "";
  const initialTheme = THEMES.includes(params.get("theme") as ParkingTheme) ? (params.get("theme") as ParkingTheme) : "dark";
  const [theme, setTheme] = useState<ParkingTheme>(initialTheme);
  const [images, setImages] = useState<string[]>([]);
  const stickerUrl = images[0] || "";
  const [error, setError] = useState("");
  const valid = tagsEnabled() && tagIds.length > 0 && tagIds.length <= TAG_MAX_QUANTITY && tagIds.every((id) => TAG_ID.test(id));

  useEffect(() => {
    if (!valid) return;
    let active = true;
    setImages([]);
    Promise.all(tagIds.map((id) => buildStickerForUrl(tagScanUrl(id), theme)))
      .then((urls) => active && setImages(urls))
      .catch(() => active && setError("We couldn't build the sticker. Please refresh the page."));
    return () => {
      active = false;
    };
  }, [tagIds, theme, valid]);

  const printAll = () => {
    if (!printStickers(tagIds.map((id, i) => ({ id, src: images[i] })), "Smart Parking Stickers")) {
      setError("Your browser blocked the print window. Allow pop-ups for this site and try again.");
    }
  };

  const download = async () => {
    const blob = await (await fetch(stickerUrl)).blob();
    const href = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = href;
    link.download = `richlifetools-smart-parking-${tagId}-${theme}.svg`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(href), 1000);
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
              {tagIds.length > 1 ? "Each sticker has its own QR. This is the first one." : <>Sticker ID <b className="text-[#0f1523]">{tagId}</b>.</>} The QR never changes, so you can update your details in the dashboard without reprinting.
            </p>

            <div className="mt-6 inline-flex rounded-2xl border border-[#dbe2ec] p-1">
              {THEMES.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTheme(t)}
                  className={`rounded-xl px-4 py-2 text-sm font-semibold ${theme === t ? "bg-[#071421] text-white" : "text-[#45516a]"}`}
                >
                  {THEME_LABELS[t]}
                </button>
              ))}
            </div>

            <div className="mt-6 rounded-2xl bg-[#f6f8fb] p-4">
              {stickerUrl ? (
                <img src={stickerUrl} alt="Your Smart Parking Sticker" className="mx-auto w-full max-w-lg" />
              ) : (
                <div className="py-16 text-sm text-[#6b7a99]">{error || "Preparing your sticker…"}</div>
              )}
            </div>

            <div className="mt-6 flex flex-wrap justify-center gap-3">
              {error && stickerUrl && <p className="w-full text-sm text-red-700">{error}</p>}
              <button
                type="button"
                disabled={!stickerUrl}
                onClick={tagIds.length > 1 ? printAll : download}
                className="inline-flex items-center gap-2 rounded-2xl bg-[#071421] px-6 py-3.5 text-sm font-bold text-white disabled:opacity-50"
              >
                {tagIds.length > 1 ? <><Printer size={17} /> Print all {tagIds.length} / Save as PDF</> : <><Download size={17} /> Download SVG</>}
              </button>
              <a
                href={tagDashboardUrl()}
                className="inline-flex items-center gap-2 rounded-2xl border border-[#dbe2ec] px-6 py-3.5 text-sm font-semibold text-[#33405a]"
              >
                <Settings2 size={16} /> Back to dashboard
              </a>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
