import { useEffect, useState } from "react";
import { CheckCircle2, Copy, Download, Loader2, MessageCircle, Settings2, Truck } from "lucide-react";
import {
  TAG_ORDER_PROOF_KEY,
  buildStickerForUrl,
  downloadDataUrl,
  registerTagOrder,
  tagDashboardUrl,
  type RegisteredTagOrder,
} from "./tags";

export const hasTagOrderProof = () => {
  try {
    return !!sessionStorage.getItem(TAG_ORDER_PROOF_KEY) && new URLSearchParams(window.location.search).has("tag_order");
  } catch {
    return false;
  }
};

type Sticker = RegisteredTagOrder["stickers"][number] & { image?: string };

/** Order page for buy-first orders: downloads, activate and share buttons. */
export function ParkingTagOrderSuccess() {
  const [order, setOrder] = useState<RegisteredTagOrder | null>(null);
  const [stickers, setStickers] = useState<Sticker[]>([]);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");

  useEffect(() => {
    let active = true;
    const load = async (attempt = 0): Promise<void> => {
      try {
        const proof = JSON.parse(sessionStorage.getItem(TAG_ORDER_PROOF_KEY) || "null");
        if (!proof) throw new Error("We couldn't find your payment details in this browser tab.");
        const result = await registerTagOrder(proof);
        if (!active) return;
        setOrder(result);
        setStickers(result.stickers);
        const images = await Promise.all(result.stickers.map((s) => buildStickerForUrl(s.scanUrl, result.theme)));
        if (active) setStickers(result.stickers.map((s, i) => ({ ...s, image: images[i] })));
      } catch (loadError) {
        // Razorpay can take a few seconds to mark a payment as captured.
        if (attempt < 3) return void window.setTimeout(() => load(attempt + 1), 2500);
        if (active) setError(loadError instanceof Error ? loadError.message : "We couldn't load your order.");
      }
    };
    load();
    return () => {
      active = false;
    };
  }, []);

  const shareText = (url: string) => `Here's your Smart Parking Sticker. Tap to set it up for your vehicle: ${url}`;
  const copy = (url: string, id: string) =>
    navigator.clipboard.writeText(url).then(() => {
      setCopied(id);
      window.setTimeout(() => setCopied(""), 1500);
    });
  const downloadAll = async () => {
    for (const s of stickers) {
      if (s.image) await downloadDataUrl(s.image, `smart-parking-sticker-${s.id}.svg`);
      await new Promise((r) => setTimeout(r, 400)); // browsers block rapid multiple downloads
    }
  };

  return (
    <div className="min-h-screen bg-[#f8f9fb] px-4 pb-16 pt-24">
      <main className="mx-auto max-w-3xl">
        <div className="rounded-3xl border border-[#e4e8f0] bg-white p-6 text-center shadow-sm sm:p-10">
          <CheckCircle2 size={44} className="mx-auto text-[#00b968]" />
          <h1 className="mt-3 text-3xl font-bold tracking-tight text-[#0f1523]" style={{ fontFamily: "'Bricolage Grotesque', sans-serif" }}>
            Payment successful
          </h1>

          {!order && !error && (
            <p className="mt-4 inline-flex items-center gap-2 text-sm text-[#6b7a99]"><Loader2 size={16} className="animate-spin" /> Preparing your stickers…</p>
          )}
          {error && (
            <p className="mx-auto mt-4 max-w-md rounded-2xl bg-amber-50 p-4 text-sm leading-6 text-amber-800">
              {error} Your payment is safe. Please don't pay again; email richlifetools.support@gmail.com with your payment receipt and we'll sort it out.
            </p>
          )}

          {order?.delivery === "physical" && (
            <div className="mx-auto mt-6 max-w-lg rounded-2xl bg-[#f6f8fb] p-5 text-left">
              <div className="flex items-center gap-2 font-bold text-[#0f1523]"><Truck size={18} /> {order.quantity} printed sticker{order.quantity > 1 ? "s" : ""} on the way</div>
              <p className="mt-2 text-sm leading-6 text-[#6b7a99]">
                We'll post them to your address. When they arrive, <b>activate each sticker before sticking it</b>: scan it, sign in with Google and add the vehicle number and phone. Giving one away? The person who gets it activates it the same way.
              </p>
              <p className="mt-2 text-xs text-[#8b95aa]">Order {order.orderId}</p>
            </div>
          )}

          {order?.delivery === "digital" && (
            <>
              <p className="mx-auto mt-3 max-w-lg text-sm leading-6 text-[#6b7a99]">
                Download, print and stick inside your windshield. Then <b>activate</b> each sticker to add the vehicle number and phone. Buying for someone else? Send them their sticker's activation link.
              </p>
              <p className="mt-1 text-xs text-[#8b95aa]">Order {order.orderId}</p>
              {stickers.length > 1 && (
                <button type="button" onClick={downloadAll} className="mt-5 inline-flex items-center gap-2 rounded-2xl bg-[#071421] px-5 py-3 text-sm font-bold text-white cursor-pointer">
                  <Download size={16} /> Download all {stickers.length}
                </button>
              )}
            </>
          )}
        </div>

        {order?.delivery === "digital" && (
          <div className="mt-6 grid gap-4">
            {stickers.map((s, index) => (
              <div key={s.id} className="grid gap-4 rounded-3xl border border-[#e4e8f0] bg-white p-4 shadow-sm sm:grid-cols-[220px_1fr] sm:items-center">
                <div className="rounded-2xl bg-[#f6f8fb] p-2">
                  {s.image ? <img src={s.image} alt={`Sticker ${s.id}`} className="w-full" /> : <div className="py-12 text-center text-xs text-[#8b95aa]">Loading…</div>}
                </div>
                <div>
                  <div className="text-sm font-bold text-[#0f1523]">Sticker {index + 1} <span className="font-mono text-xs font-normal text-[#6b7a99]">· {s.id}</span></div>
                  <div className={`mt-1 text-xs font-semibold ${s.activateUrl ? "text-amber-700" : "text-[#008d50]"}`}>{s.activateUrl ? "Not activated yet" : "Activated"}</div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button type="button" disabled={!s.image} onClick={() => s.image && downloadDataUrl(s.image, `smart-parking-sticker-${s.id}.svg`)} className="inline-flex items-center gap-1.5 rounded-xl border border-[#dbe2ec] px-3 py-2 text-sm font-semibold text-[#33405a] disabled:opacity-50 cursor-pointer">
                      <Download size={15} /> Download
                    </button>
                    {s.activateUrl && (
                      <>
                        <a href={s.activateUrl} className="inline-flex items-center gap-1.5 rounded-xl bg-[#00b968] px-3 py-2 text-sm font-bold text-white">Activate</a>
                        <a href={`https://wa.me/?text=${encodeURIComponent(shareText(s.activateUrl))}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-xl bg-[#25d366] px-3 py-2 text-sm font-bold text-[#063d1f]">
                          <MessageCircle size={15} /> Share
                        </a>
                        <button type="button" onClick={() => copy(s.activateUrl!, s.id)} className="inline-flex items-center gap-1.5 rounded-xl border border-[#dbe2ec] px-3 py-2 text-sm font-semibold text-[#33405a] cursor-pointer">
                          <Copy size={15} /> {copied === s.id ? "Copied" : "Copy link"}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {order && (
          <div className="mt-6 rounded-3xl border border-[#e4e8f0] bg-white p-5 text-center shadow-sm">
            <p className="text-sm text-[#6b7a99]">Your stickers are also listed in your dashboard. Sign in with Google using the email from this order.</p>
            <a href={tagDashboardUrl()} className="mt-3 inline-flex items-center gap-2 rounded-2xl bg-[#071421] px-5 py-3 text-sm font-bold text-white">
              <Settings2 size={16} /> Open my dashboard
            </a>
          </div>
        )}
      </main>
    </div>
  );
}
