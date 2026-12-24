import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { ArrowLeft, Loader2, Minus, Plus, QrCode, ShieldCheck } from "lucide-react";
import { PHONE_COUNTRIES, getBrowserCountry, loadRazorpayCheckout, type PhoneCountryCode } from "./ParkingStickerBuilder";
import {
  TAG_DESIGNS,
  TAG_MAX_QUANTITY,
  TAG_ORDER_CONTACT_KEY,
  TAG_ORDER_PROOF_KEY,
  buildStickerForUrl,
  formatMoney,
  tagDemoUrl,
  tagServiceReady,
  useTagStore,
  type TagDesignTheme,
} from "./tags";
import { PARKING_ORDER_SUCCESS_ROUTE } from "../../utils/routes";
import { trackMetaEvent, trackMetaPurchase } from "../../utils/metaPixel";

const SUPPORT_FORM_ENDPOINT =
  (import.meta.env.VITE_PARKING_REQUEST_FORM_ENDPOINT as string | undefined)?.trim() ||
  "https://formsubmit.co/ajax/richlifetools.support@gmail.com";

const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());
const inputClass =
  "w-full rounded-2xl border border-[#dbe2ec] bg-white px-4 py-3 text-sm outline-none focus:border-[#00b968] focus:ring-4 focus:ring-emerald-50";
const flag = (code: string) => code.replace(/[A-Z]/g, (l) => String.fromCodePoint(l.charCodeAt(0) + 127397));

/** Buy-first checkout: design, quantity and delivery only. Sticker details are added at activation. */
export function ParkingTagCheckout({ onBack }: { onBack: () => void }) {
  const navigate = useNavigate();
  const [theme, setTheme] = useState<TagDesignTheme>("lime");
  const [delivery, setDelivery] = useState<"digital" | "physical">("digital");
  const [quantity, setQuantity] = useState(1);
  const [country, setCountry] = useState<string>(); // undefined = wherever the visitor is
  const { store, reload } = useTagStore(country);
  const [email, setEmail] = useState("");
  const [phoneCountry, setPhoneCountry] = useState<PhoneCountryCode>(() => getBrowserCountry());
  const [phone, setPhone] = useState("");
  const [ship, setShip] = useState({ name: "", addressLine: "", pincode: "", city: "", state: "" });
  const [previews, setPreviews] = useState<Partial<Record<TagDesignTheme, string>>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<"" | "opening" | "confirming">("");

  useEffect(() => {
    let active = true;
    Promise.all(TAG_DESIGNS.map(async ({ theme: t }) => [t, await buildStickerForUrl(tagDemoUrl(), t)] as const))
      .then((entries) => active && setPreviews(Object.fromEntries(entries)))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const dialCode = PHONE_COUNTRIES.find(([code]) => code === phoneCountry)?.[2] ?? "+91";
  const fullPhone = dialCode + phone.replace(/\D/g, "");
  const options = (["digital", "physical"] as const).filter((d) => store.products[d].on);
  const forSale = options.length > 0;
  const unitPrice = store.products[delivery].price;
  const total = unitPrice * quantity;
  const price = (amount: number) => formatMoney(amount, store.currency);

  // A country may not sell what was picked before.
  useEffect(() => {
    if (!store.products[delivery].on) setDelivery(store.products.digital.on ? "digital" : store.products.physical.on ? "physical" : "digital");
  }, [store, delivery]);

  const problems = useMemo(() => {
    const list: string[] = [];
    if (!isEmail(email)) list.push("email");
    if (phone.replace(/\D/g, "").length < 6) list.push("phone");
    if (delivery === "physical") {
      if (ship.name.trim().length < 2) list.push("name");
      if (ship.addressLine.trim().length < 5) list.push("address");
      if (!/^[1-9][0-9]{5}$/.test(ship.pincode)) list.push("PIN code");
      if (ship.city.trim().length < 2) list.push("city");
      if (ship.state.trim().length < 2) list.push("state");
    }
    return list;
  }, [email, phone, delivery, ship]);

  const notifySupport = (orderId: string, paymentId: string) => {
    const payload = {
      _subject: `Smart Parking – ${delivery === "physical" ? "PRINTED ORDER TO POST" : "digital order"} #${orderId}`,
      _template: "table",
      requestType: "Smart Parking Sticker order (activate-later)",
      orderId,
      paymentId,
      deliveryType: delivery,
      quantity: String(quantity),
      design: TAG_DESIGNS.find((d) => d.theme === theme)?.label,
      total: price(total),
      country: store.name,
      email: email.trim(),
      phone: fullPhone,
      shippingAddress:
        delivery === "physical"
          ? [ship.name, ship.addressLine, ship.city, ship.state, ship.pincode, "India"].map((s) => s.trim()).filter(Boolean).join(", ")
          : "Digital download",
      submittedAt: new Date().toISOString(),
    };
    fetch(SUPPORT_FORM_ENDPOINT, {
      method: "POST",
      keepalive: true,
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(payload),
    }).catch(() => {});
  };

  const pay = async () => {
    if (problems.length) {
      setError(`Please check: ${problems.join(", ")}.`);
      return;
    }
    setError("");
    setBusy("opening");
    trackMetaEvent("InitiateCheckout", { value: total / 100, currency: store.currency, content_name: "Smart Car Parking Sticker", content_type: "product" });

    try {
      if (!(await tagServiceReady())) {
        throw new Error("We can't create stickers right now, so we haven't started the payment. Please try again in a few minutes.");
      }
      const response = await fetch("/api/razorpay/tag-create-order", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          deliveryType: delivery,
          quantity,
          theme,
          buyerCountry: store.country,
          unitPrice,
          currency: store.currency,
          email: email.trim(),
          phone: fullPhone,
          ...(delivery === "physical" ? { ...ship, country: "India" } : {}),
        }),
      });
      const order = await response.json();
      if (response.status === 409) reload();
      if (!response.ok || !order?.orderId) throw new Error(order?.error || "Unable to start checkout.");

      await loadRazorpayCheckout();
      if (!window.Razorpay) throw new Error("Razorpay Checkout is unavailable. Please try again.");

      const razorpay = new window.Razorpay({
        key: order.keyId,
        amount: order.amount,
        currency: order.currency,
        name: "TheRichLifePlan",
        description: `Smart Parking Sticker × ${quantity} (${delivery === "physical" ? "printed" : "digital"})`,
        order_id: order.orderId,
        prefill: { email: email.trim(), contact: fullPhone, name: delivery === "physical" ? ship.name.trim() : undefined },
        theme: { color: "#071421" },
        handler: (paymentResponse: any) => {
          setBusy("confirming");
          const proof = {
            razorpay_order_id: String(paymentResponse?.razorpay_order_id || order.orderId),
            razorpay_payment_id: String(paymentResponse?.razorpay_payment_id || ""),
            razorpay_signature: String(paymentResponse?.razorpay_signature || ""),
          };
          // The order page sends this proof to the tag service, which re-checks it with Razorpay.
          sessionStorage.setItem(TAG_ORDER_PROOF_KEY, JSON.stringify(proof));
          sessionStorage.setItem(TAG_ORDER_CONTACT_KEY, JSON.stringify({ phone: fullPhone }));
          trackMetaPurchase(proof.razorpay_payment_id || proof.razorpay_order_id, total / 100, store.currency);
          notifySupport(proof.razorpay_order_id, proof.razorpay_payment_id);
          navigate(`${PARKING_ORDER_SUCCESS_ROUTE}?tag_order=${encodeURIComponent(proof.razorpay_order_id)}`, { replace: true });
        },
      });
      razorpay.on?.("payment.failed", (failure: any) => {
        setBusy("");
        setError(failure?.error?.description || "Payment failed. Please try again.");
      });
      razorpay.open();
      setBusy("");
    } catch (checkoutError) {
      setBusy("");
      setError(checkoutError instanceof Error ? checkoutError.message : "Unable to start checkout.");
    }
  };

  return (
    <div className="min-h-screen bg-[#f8f9fb] px-4 pb-16 pt-24 sm:px-6">
      <main className="mx-auto max-w-5xl">
        <button type="button" onClick={onBack} className="mb-6 inline-flex items-center gap-2 text-sm text-[#6b7a99] hover:text-[#0f1523] cursor-pointer">
          <ArrowLeft size={16} /> Back to product
        </button>
        <div className="text-xs font-mono uppercase tracking-widest text-[#008d50]">Smart Parking Sticker</div>
        <h1 className="mt-2 text-3xl font-bold tracking-tight text-[#0f1523] sm:text-4xl" style={{ fontFamily: "'Bricolage Grotesque', sans-serif" }}>
          Get your stickers
        </h1>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-[#6b7a99]">
          Pick a design and how many you need. After paying, each sticker is activated by scanning it and signing in with Google. That's when you add the vehicle number and phone.
        </p>

        <div className="mt-8 grid gap-6 lg:grid-cols-[1.25fr_1fr]">
          <section className="rounded-3xl border border-[#e4e8f0] bg-white p-6 shadow-sm">
            <h2 className="text-lg font-bold text-[#0f1523]">1. Choose a design</h2>
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {TAG_DESIGNS.map((d) => (
                <button
                  key={d.theme}
                  type="button"
                  onClick={() => setTheme(d.theme)}
                  className={`rounded-2xl border-2 p-2 text-left transition cursor-pointer ${theme === d.theme ? "border-[#00b968] bg-[#effcf5]" : "border-transparent bg-[#f6f8fb]"}`}
                >
                  <div className="aspect-[3/2] overflow-hidden rounded-xl p-1">
                    {previews[d.theme] ? <img src={previews[d.theme]} alt={`${d.label} design`} className="h-full w-full object-contain" /> : null}
                  </div>
                  <div className="mt-2 text-sm font-semibold text-[#0f1523]">{d.label}</div>
                  <div className="text-xs text-[#6b7a99]">{d.note}</div>
                </button>
              ))}
            </div>
            <div className="mt-5 rounded-2xl bg-[#f6f8fb] p-4">
              {previews[theme] ? (
                <img src={previews[theme]} alt="Selected sticker design with a sample QR" className={`mx-auto w-full ${theme === "bike" ? "max-w-[230px]" : "max-w-md"}`} />
              ) : (
                <div className="py-16 text-center text-sm text-[#6b7a99]">Loading preview…</div>
              )}
              <p className="mt-3 flex items-start gap-2 text-xs leading-5 text-[#6b7a99]">
                <QrCode size={16} className="mt-0.5 flex-shrink-0 text-[#00b968]" />
                Actual size {TAG_DESIGNS.find((d) => d.theme === theme)?.size}. This preview has a sample QR. Scan it with your phone to see the page people get when they scan a real sticker. Your stickers get their own QR.
              </p>
            </div>
          </section>

          <section className="rounded-3xl border border-[#e4e8f0] bg-white p-6 shadow-sm">
            <h2 className="text-lg font-bold text-[#0f1523]">2. How many, and how?</h2>
            {store.countries.length > 0 && (
              <label className="mt-3 flex flex-wrap items-center gap-2 text-xs text-[#6b7a99]">
                Buying from
                <select value={store.country} onChange={(e) => setCountry(e.target.value)} className="max-w-[220px] rounded-xl border border-[#dbe2ec] bg-white px-2 py-1.5 text-sm font-semibold text-[#0f1523]">
                  {store.countries.map((c) => (
                    <option key={c.code} value={c.code}>{c.name}</option>
                  ))}
                  {!store.countries.some((c) => c.code === store.country) && <option value={store.country}>{store.country ? store.name : "Another country"}</option>}
                  {store.countries.some((c) => c.code === store.country) && <option value="">Another country</option>}
                </select>
              </label>
            )}
            {!forSale && (
              <p className="mt-4 rounded-2xl bg-[#fff5df] p-4 text-sm leading-6 text-[#8a5a00]">
                We don't sell stickers in {store.name} yet. <a className="font-semibold underline" href="/contact">Tell us you're interested</a>.
              </p>
            )}
            <div className={`mt-4 grid gap-3 ${options.length > 1 ? "grid-cols-2" : ""}`}>
              {options.map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDelivery(d)}
                  className={`rounded-2xl border-2 p-4 text-left cursor-pointer ${delivery === d ? "border-[#00b968] bg-[#effcf5]" : "border-[#e4e8f0]"}`}
                >
                  <div className="text-sm font-bold text-[#0f1523]">{d === "digital" ? "Download" : "Printed"}</div>
                  <div className="mt-1 text-xs text-[#6b7a99]">
                    {price(store.products[d].price)} each · {d === "digital" ? "print it yourself" : "posted in India"}
                  </div>
                </button>
              ))}
            </div>

            <div className="mt-5 flex items-center justify-between rounded-2xl border border-[#e4e8f0] p-3">
              <span className="text-sm font-semibold text-[#33405a]">Quantity</span>
              <div className="flex items-center gap-3">
                <button type="button" aria-label="Fewer" onClick={() => setQuantity((q) => Math.max(1, q - 1))} className="grid h-9 w-9 place-items-center rounded-xl border border-[#dbe2ec] cursor-pointer"><Minus size={16} /></button>
                <input
                  aria-label="Quantity"
                  inputMode="numeric"
                  value={quantity}
                  onChange={(e) => setQuantity(Math.min(TAG_MAX_QUANTITY, Math.max(1, Number(e.target.value.replace(/\D/g, "")) || 1)))}
                  className="w-12 rounded-xl border border-[#dbe2ec] py-1.5 text-center text-sm font-bold"
                />
                <button type="button" aria-label="More" onClick={() => setQuantity((q) => Math.min(TAG_MAX_QUANTITY, q + 1))} className="grid h-9 w-9 place-items-center rounded-xl border border-[#dbe2ec] cursor-pointer"><Plus size={16} /></button>
              </div>
            </div>
            <p className="mt-2 text-xs text-[#8b95aa]">Need more than {TAG_MAX_QUANTITY}? <a className="font-semibold text-[#008d50]" href="/contact">Ask for a bulk quote</a>.</p>

            <h2 className="mt-6 text-lg font-bold text-[#0f1523]">3. Your details</h2>
            <div className="mt-4 grid gap-3">
              <label className="block">
                <span className="mb-1.5 block text-sm font-semibold text-[#33405a]">Email *</span>
                <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@gmail.com" className={inputClass} />
                <span className="mt-1 block text-xs text-[#8b95aa]">Use the email of your Google account. Signing in with it lets you activate these stickers.</span>
              </label>
              <label className="block">
                <span className="mb-1.5 block text-sm font-semibold text-[#33405a]">Phone *</span>
                <div className="flex gap-2">
                  <select aria-label="Country calling code" value={phoneCountry} onChange={(e) => setPhoneCountry(e.target.value as PhoneCountryCode)} className="rounded-2xl border border-[#dbe2ec] bg-white px-2 py-3 text-sm">
                    {PHONE_COUNTRIES.map(([code, , dial]) => (
                      <option key={code} value={code}>{flag(code)} {dial}</option>
                    ))}
                  </select>
                  <input type="tel" inputMode="tel" autoComplete="tel-national" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="98765 43210" className={inputClass} />
                </div>
                <span className="mt-1 block text-xs text-[#8b95aa]">For order updates only. It isn't shown on the sticker unless you add it when activating.</span>
              </label>

              {delivery === "physical" && (
                <>
                  <label className="block"><span className="mb-1.5 block text-sm font-semibold text-[#33405a]">Name for delivery *</span><input autoComplete="name" value={ship.name} onChange={(e) => setShip({ ...ship, name: e.target.value })} className={inputClass} /></label>
                  <label className="block"><span className="mb-1.5 block text-sm font-semibold text-[#33405a]">Address *</span><input autoComplete="street-address" value={ship.addressLine} onChange={(e) => setShip({ ...ship, addressLine: e.target.value })} placeholder="Flat, building, street, locality" className={inputClass} /></label>
                  <div className="grid grid-cols-3 gap-2">
                    <label className="block"><span className="mb-1.5 block text-sm font-semibold text-[#33405a]">PIN *</span><input inputMode="numeric" autoComplete="postal-code" value={ship.pincode} onChange={(e) => setShip({ ...ship, pincode: e.target.value.replace(/\D/g, "").slice(0, 6) })} className={inputClass} /></label>
                    <label className="block"><span className="mb-1.5 block text-sm font-semibold text-[#33405a]">City *</span><input autoComplete="address-level2" value={ship.city} onChange={(e) => setShip({ ...ship, city: e.target.value })} className={inputClass} /></label>
                    <label className="block"><span className="mb-1.5 block text-sm font-semibold text-[#33405a]">State *</span><input autoComplete="address-level1" value={ship.state} onChange={(e) => setShip({ ...ship, state: e.target.value })} className={inputClass} /></label>
                  </div>
                </>
              )}
            </div>

            <div className="mt-6 flex items-center justify-between border-t border-[#e4e8f0] pt-5">
              <span className="text-sm text-[#6b7a99]">{quantity} × {price(unitPrice)}</span>
              <span className="text-2xl font-bold text-[#0f1523]">{price(total)}</span>
            </div>
            {error && <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
            <button
              type="button"
              onClick={pay}
              disabled={busy !== "" || !forSale}
              className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-[#00b968] px-6 py-4 text-base font-bold text-white transition hover:bg-[#00a85a] disabled:opacity-60 cursor-pointer"
            >
              {busy ? <Loader2 size={18} className="animate-spin" /> : null}
              {busy === "confirming" ? "Confirming payment…" : busy === "opening" ? "Opening payment…" : forSale ? `Pay ${price(total)}` : "Not available here yet"}
            </button>
            <p className="mt-3 flex items-center justify-center gap-1.5 text-xs text-[#8b95aa]"><ShieldCheck size={14} /> Secure payment by Razorpay</p>
          </section>
        </div>
      </main>
    </div>
  );
}
