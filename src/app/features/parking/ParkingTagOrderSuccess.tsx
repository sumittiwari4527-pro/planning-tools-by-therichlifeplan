import { useEffect, useState, type FormEvent } from "react";
import { CheckCircle2, Copy, Download, Loader2, MessageCircle, Printer, Settings2, Truck, Users } from "lucide-react";
import {
  TAG_BULK_FROM,
  TAG_ORDER_CONTACT_KEY,
  TAG_ORDER_PROOF_KEY,
  buildStickerForUrl,
  downloadStickersPdf,
  isTicketDesign,
  registerTagOrder,
  setupTagFromOrder,
  tagDashboardUrl,
  tagsEnabled,
  type RazorpayProof,
  type RegisteredTagOrder,
  type TagSetupDetails,
} from "./tags";

export const isTagOrderPage = () => tagsEnabled() && new URLSearchParams(window.location.search).has("tag_order");

type Sticker = RegisteredTagOrder["stickers"][number] & { image?: string; live?: boolean };

const readSession = <T,>(key: string): T | null => {
  try {
    return JSON.parse(sessionStorage.getItem(key) || "null");
  } catch {
    return null;
  }
};

const input =
  "w-full rounded-xl border border-[#dbe2ec] bg-white px-3.5 py-2.5 text-sm outline-none focus:border-[#00b968] focus:ring-4 focus:ring-emerald-50";

/** Short setup form used right on the order page. No sign-in: the payment proof shows it's the buyer. */
function SetupForm({ proof, tagId, defaultPhone, onDone }: { proof: RazorpayProof; tagId: string; defaultPhone: string; onDone: () => void }) {
  const [d, setD] = useState<TagSetupDetails>({
    vehicle_no: "",
    display_name: "",
    phone: defaultPhone,
    show_call: true,
    whatsapp_enabled: false,
    emergency_enabled: false,
    emergency_name: "",
    emergency_phone: "",
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const set = <K extends keyof TagSetupDetails>(k: K, v: TagSetupDetails[K]) => setD((prev) => ({ ...prev, [k]: v }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      await setupTagFromOrder(proof, tagId, d);
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="mt-4 grid gap-3 rounded-2xl bg-[#f6f8fb] p-4 text-left">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm font-semibold text-[#33405a]">Vehicle number *
          <input required value={d.vehicle_no} onChange={(e) => set("vehicle_no", e.target.value.toUpperCase())} placeholder="DL01AB1234" className={`${input} mt-1`} />
        </label>
        <label className="block text-sm font-semibold text-[#33405a]">First name (optional)
          <input value={d.display_name} onChange={(e) => set("display_name", e.target.value)} className={`${input} mt-1`} />
        </label>
      </div>
      <label className="block text-sm font-semibold text-[#33405a]">Phone with country code
        <input type="tel" value={d.phone} onChange={(e) => set("phone", e.target.value)} placeholder="+919876543210" className={`${input} mt-1`} />
      </label>
      <label className="flex items-center gap-2 text-sm text-[#33405a]"><input type="checkbox" checked={d.show_call} onChange={(e) => set("show_call", e.target.checked)} className="h-4 w-4 accent-[#00b968]" /> <span>Show a <b>Call</b> button</span></label>
      <label className="flex items-center gap-2 text-sm text-[#33405a]"><input type="checkbox" checked={d.whatsapp_enabled} onChange={(e) => set("whatsapp_enabled", e.target.checked)} className="h-4 w-4 accent-[#00b968]" /> <span>Show a <b>WhatsApp</b> button (same number)</span></label>
      <label className="flex items-center gap-2 text-sm text-[#33405a]"><input type="checkbox" checked={d.emergency_enabled} onChange={(e) => set("emergency_enabled", e.target.checked)} className="h-4 w-4 accent-[#00b968]" /> <span>Add an <b>emergency contact</b></span></label>
      {d.emergency_enabled && (
        <div className="grid gap-3 sm:grid-cols-2">
          <input value={d.emergency_name} onChange={(e) => set("emergency_name", e.target.value)} placeholder='Who? e.g. "Brother"' className={input} />
          <input type="tel" value={d.emergency_phone} onChange={(e) => set("emergency_phone", e.target.value)} placeholder="+919812345678" className={input} />
        </div>
      )}
      {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <button type="submit" disabled={saving} className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#00b968] px-5 py-3 text-sm font-bold text-white disabled:opacity-60 cursor-pointer">
        {saving && <Loader2 size={16} className="animate-spin" />} Save and make it live
      </button>
      <p className="text-xs text-[#8b95aa]">You can change these anytime from your dashboard.</p>
    </form>
  );
}

/** Order page for buy-first orders. Layout depends on quantity: 1 → set up here; 2–5 → list; 6+ → bulk. */
export function ParkingTagOrderSuccess() {
  const [proof] = useState(() => readSession<RazorpayProof>(TAG_ORDER_PROOF_KEY));
  const [defaultPhone] = useState(() => readSession<{ phone?: string }>(TAG_ORDER_CONTACT_KEY)?.phone || "");
  const [order, setOrder] = useState<RegisteredTagOrder | null>(null);
  const [stickers, setStickers] = useState<Sticker[]>([]);
  const [openForm, setOpenForm] = useState("");
  const [error, setError] = useState("");
  const [recover, setRecover] = useState(false);
  const [copied, setCopied] = useState("");
  const [saving, setSaving] = useState("");

  useEffect(() => {
    let active = true;
    const load = async (attempt = 0): Promise<void> => {
      try {
        if (!proof) return setRecover(true); // opened in another tab or browser
        const result = await registerTagOrder(proof);
        if (!active) return;
        setOrder(result);
        setStickers(result.stickers);
        if (result.stickers.length === 1 && result.stickers[0].activateUrl) setOpenForm(result.stickers[0].id);
        if (result.quantity >= TAG_BULK_FROM) return; // bulk orders show no pictures, only the PDF
        const images = await Promise.all(result.stickers.map((s) => buildStickerForUrl(s.scanUrl, result.theme)));
        if (active) setStickers((prev) => prev.map((s, i) => ({ ...s, image: images[i] })));
      } catch (loadError) {
        // Razorpay can take a few seconds to mark a payment as captured.
        if (attempt < 3) return void window.setTimeout(() => load(attempt + 1), 2500);
        console.error("Couldn't load the order", loadError);
        if (active) setRecover(true);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [proof]);

  const markLive = (id: string) => {
    setStickers((prev) => prev.map((s) => (s.id === id ? { ...s, activateUrl: null, live: true } : s)));
    setOpenForm("");
  };
  const copy = (text: string, key: string) =>
    navigator.clipboard.writeText(text).then(() => {
      setCopied(key);
      window.setTimeout(() => setCopied(""), 1500);
    });
  const shareText = (url: string) => `Here's your Smart Parking Sticker. Tap to set it up for your vehicle: ${url}`;
  const download = async (list: Sticker[], mode: "home" | "shop") => {
    if (!order) return;
    setSaving(`${mode}-${list.length > 1 ? "all" : list[0].id}`);
    setError("");
    try {
      await downloadStickersPdf(list.map((s) => ({ id: s.id, url: s.scanUrl })), order.theme, mode);
    } catch (pdfError) {
      console.error("Couldn't build the PDF", pdfError);
      setError("We couldn't make the PDF. Please try again, or open your dashboard to download it.");
    } finally {
      setSaving("");
    }
  };

  const isBulk = !!order && order.delivery === "digital" && order.quantity >= TAG_BULK_FROM;
  const shopReady = !!order && isTicketDesign(order.theme);

  return (
    <div className="min-h-screen bg-[#f8f9fb] px-4 pb-16 pt-24">
      <main className="mx-auto max-w-3xl">
        <div className="rounded-3xl border border-[#e4e8f0] bg-white p-6 text-center shadow-sm sm:p-10">
          {proof && <CheckCircle2 size={44} className="mx-auto text-[#00b968]" />}
          <h1 className="mt-3 text-3xl font-bold tracking-tight text-[#0f1523]" style={{ fontFamily: "'Bricolage Grotesque', sans-serif" }}>
            {proof ? "Payment successful" : "Find your stickers"}
          </h1>
          {order && <p className="mt-1 text-xs text-[#8b95aa]">Order {order.orderId}</p>}

          {!order && !recover && (
            <p className="mt-4 inline-flex items-center gap-2 text-sm text-[#6b7a99]"><Loader2 size={16} className="animate-spin" /> Preparing your stickers…</p>
          )}
          {error && <p className="mx-auto mt-4 max-w-md rounded-2xl bg-amber-50 p-4 text-sm leading-6 text-amber-800">{error}</p>}
          {recover && (
            <div className="mx-auto mt-4 max-w-md rounded-2xl bg-amber-50 p-4 text-left text-sm leading-6 text-amber-900">
              <b>If you've paid, please don't pay again.</b> Your order is saved separately from this page. Open your dashboard and sign in with Google using the <b>email from your order</b> to find your stickers.
              <p className="mt-2">Not there after 10 minutes, or using a different email? Write to richlifetools.support@gmail.com with your payment receipt.</p>
            </div>
          )}

          {order?.delivery === "physical" && (
            <div className="mx-auto mt-6 max-w-lg rounded-2xl bg-[#f6f8fb] p-5 text-left">
              <div className="flex items-center gap-2 font-bold text-[#0f1523]"><Truck size={18} /> {order.quantity} printed sticker{order.quantity > 1 ? "s" : ""} on the way</div>
              <p className="mt-2 text-sm leading-6 text-[#6b7a99]">
                We'll post them to your address. When they arrive, <b>set up each sticker before sticking it</b>: scan it, sign in with Google and add the vehicle number and phone. Giving one away? The person who gets it sets it up the same way.
              </p>
            </div>
          )}

          {order?.delivery === "digital" && !isBulk && stickers.length === 1 && (
            <p className="mx-auto mt-3 max-w-lg text-sm leading-6 text-[#6b7a99]">One last step: add the details people see when they scan it. Then download the PDF and print it.</p>
          )}
          {order?.delivery === "digital" && !isBulk && stickers.length > 1 && (
            <p className="mx-auto mt-3 max-w-lg text-sm leading-6 text-[#6b7a99]">Set up the stickers you'll use, and <b>share</b> the others with whoever will use them, so they add their own details.</p>
          )}
          {order?.delivery === "digital" && stickers.length > 1 && (
            <div className="mt-5 flex flex-wrap justify-center gap-3">
              <button type="button" disabled={!!saving} onClick={() => download(stickers, "home")} className="inline-flex items-center gap-2 rounded-2xl bg-[#071421] px-5 py-3 text-sm font-bold text-white disabled:opacity-50 cursor-pointer">
                <Printer size={16} /> {saving === "home-all" ? "Making PDF…" : `Print all ${stickers.length} (A4 PDF)`}
              </button>
              {shopReady && (
                <button type="button" disabled={!!saving} onClick={() => download(stickers, "shop")} className="inline-flex items-center gap-2 rounded-2xl border border-[#dbe2ec] px-5 py-3 text-sm font-semibold text-[#33405a] disabled:opacity-50 cursor-pointer">
                  <Download size={16} /> {saving === "shop-all" ? "Making PDF…" : "File for a print shop"}
                </button>
              )}
            </div>
          )}
          {order?.delivery === "digital" && (
            <p className="mx-auto mt-4 max-w-lg text-xs leading-5 text-[#6b7a99]">
              Printing at home: choose <b>100% or "Actual size"</b>, not "Fit to page". On plain paper, tape the sticker inside your windscreen facing out.
            </p>
          )}
        </div>

        {isBulk && order && (
          <div className="mt-6 rounded-3xl border border-[#e4e8f0] bg-white p-6 shadow-sm">
            <div className="flex items-center gap-2 text-lg font-bold text-[#0f1523]"><Users size={20} /> How your {order.quantity} stickers get set up</div>
            <ol className="mt-3 grid gap-2 text-sm leading-6 text-[#45516a]">
              <li><b>1.</b> Print them with the button above and hand them out.</li>
              <li><b>2.</b> Each person <b>scans their sticker</b>, signs in with Google and adds their own vehicle number and phone. No links to send.</li>
              <li><b>3.</b> Track progress in your dashboard (for example "3 of {order.quantity} set up"). You won't see people's phone numbers.</li>
            </ol>
            <p className="mt-3 text-xs leading-5 text-[#8b95aa]">
              Want more control? In your dashboard, switch the order to <b>links only</b>: then a sticker can only be set up by someone you send its link to.
            </p>
          </div>
        )}

        {order?.delivery === "digital" && !isBulk && (
          <div className="mt-6 grid gap-4">
            {stickers.map((s, index) => {
              const waiting = !!s.activateUrl;
              return (
                <div key={s.id} className="rounded-3xl border border-[#e4e8f0] bg-white p-4 shadow-sm">
                  <div className="grid gap-4 sm:grid-cols-[220px_1fr] sm:items-center">
                    <div className="rounded-2xl bg-[#f6f8fb] p-2">
                      {s.image ? <img src={s.image} alt={`Sticker ${s.id}`} className="mx-auto max-h-52 w-full object-contain" /> : <div className="py-12 text-center text-xs text-[#8b95aa]">Loading…</div>}
                    </div>
                    <div>
                      <div className="text-sm font-bold text-[#0f1523]">
                        {stickers.length > 1 ? `Sticker ${index + 1}` : "Your sticker"} <span className="font-mono text-xs font-normal text-[#6b7a99]">· {s.id}</span>
                      </div>
                      <div className={`mt-1 text-xs font-semibold ${waiting ? "text-amber-700" : "text-[#008d50]"}`}>
                        {waiting ? "Not set up yet" : s.live ? "Live. Scan it to see what others will see." : "Set up"}
                      </div>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button type="button" disabled={!!saving} onClick={() => download([s], "home")} className="inline-flex items-center gap-1.5 rounded-xl border border-[#dbe2ec] px-3 py-2 text-sm font-semibold text-[#33405a] disabled:opacity-50 cursor-pointer">
                          <Printer size={15} /> {saving === `home-${s.id}` ? "Making PDF…" : "Print at home (PDF)"}
                        </button>
                        {shopReady && stickers.length === 1 && (
                          <button type="button" disabled={!!saving} onClick={() => download([s], "shop")} className="inline-flex items-center gap-1.5 rounded-xl border border-[#dbe2ec] px-3 py-2 text-sm font-semibold text-[#33405a] disabled:opacity-50 cursor-pointer">
                            <Download size={15} /> {saving === `shop-${s.id}` ? "Making PDF…" : "File for a print shop"}
                          </button>
                        )}
                        {waiting && stickers.length > 1 && (
                          <>
                            <button type="button" onClick={() => setOpenForm(openForm === s.id ? "" : s.id)} className="inline-flex items-center gap-1.5 rounded-xl bg-[#00b968] px-3 py-2 text-sm font-bold text-white cursor-pointer">
                              {openForm === s.id ? "Close" : "Set up"}
                            </button>
                            <a href={`https://wa.me/?text=${encodeURIComponent(shareText(s.activateUrl!))}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-xl bg-[#25d366] px-3 py-2 text-sm font-bold text-[#063d1f]">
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
                  {waiting && openForm === s.id && proof && (
                    <SetupForm proof={proof} tagId={s.id} defaultPhone={defaultPhone} onDone={() => markLive(s.id)} />
                  )}
                </div>
              );
            })}
          </div>
        )}

        {(order || recover) && (
          <div className="mt-6 rounded-3xl border border-[#e4e8f0] bg-white p-5 text-center shadow-sm">
            <p className="text-sm text-[#6b7a99]">
              To change details later, see scans, or give a sticker to someone else, open your dashboard and sign in with Google using the email from this order.
            </p>
            <a href={tagDashboardUrl()} className="mt-3 inline-flex items-center gap-2 rounded-2xl bg-[#071421] px-5 py-3 text-sm font-bold text-white">
              <Settings2 size={16} /> Open my dashboard
            </a>
          </div>
        )}
      </main>
    </div>
  );
}
