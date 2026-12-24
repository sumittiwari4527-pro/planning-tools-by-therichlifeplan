import { useEffect, useState } from "react";
import { ArrowLeft, Check, FileText, ShieldCheck, Sparkles, ArrowRight, Phone, QrCode, MessageCircle, CarFront, Clock3, Eye } from "lucide-react";
import type { Product } from "./types";
import lightTemplateUrl from "../parking/assets/parking-template-light.svg?url";
import darkTemplateUrl from "../parking/assets/parking-template-dark.svg?url";
import physicalTemplateUrl from "../parking/assets/parking-template-physical.svg?url";

import option2CarUrl from "./assets/option2-car-hero.webp?url";
import moneyFlowPreviewUrl from "./assets/moneyflow-dashboard-preview.svg?url";
import { trackMetaEvent } from "../../utils/metaPixel";
import { TAG_DESIGNS, buildStickerForUrl, formatMoney, tagDemoUrl, tagsEnabled, useTagStore } from "../parking/tags";

// With the ID-based tag service switched on, people buy first and add their details when they activate.
const TAGS = tagsEnabled();

const typeLabels: Record<Product["type"], string> = {
  ebook: "Ebook",
  template: "Template",
  printable: "Printable",
  tool: "Digital Tool",
  book: "Amazon Book",
};

const parkingDetails = {
  headline: "Let people contact you when your parked car needs attention.",
  description:
    "A personalized QR parking sticker that gives someone a simple way to contact you without printing your phone number directly on the sticker.",
  highlights: [
    TAGS ? "Your own QR linked to details you can change anytime" : "Personalized QR code linked to your contact details",
    TAGS ? "Four ticket-style designs for cars and bikes, as a download or a printed sticker" : "Dark, Light and Clean designs plus a physical sticker option",
    TAGS ? "One-tap call, WhatsApp and emergency contact from the scan page" : "One-tap call and email from the contact page",
    TAGS ? "Buy for yourself, family or a whole society, in any quantity" : "Free 24-hour personalized preview before purchase",
    TAGS ? "Print-ready PDF at exact size, for home printers and print shops" : "Downloadable SVG ready for printing",
    "No app required for the person scanning",
  ],
};

const productDetails: Record<string, {
  headline: string;
  description: string;
  highlights: string[];
}> = {
  "ai-life-upgrade": {
    headline: "Use AI to save time, think better and simplify everyday life.",
    description: "A practical, example-driven guide to using AI for work, planning, learning, family life and everyday tasks — without getting lost in technical jargon.",
    highlights: ["Ready-to-use prompts and workflows", "Real everyday examples", "Simple step-by-step guidance", "Designed for beginners and busy people"],
  },
  "smart-goal-planner": {
    headline: "Turn your goals into a practical monthly money plan.",
    description: "A goal-based planning system that helps you understand affordability, monthly allocations, timelines and trade-offs before you commit your money.",
    highlights: ["Plan multiple financial goals", "Account for expenses and EMIs", "See goal feasibility and timelines", "Build a practical SIP strategy"],
  },
  "mermaid-coloring-book": {
    headline: "A fun printable mermaid adventure for little artists.",
    description: "A kid-friendly printable coloring experience designed for young children, with simple illustrations and plenty of space to color.",
    highlights: ["Designed for ages 3–6", "24-page printable experience", "Simple, child-friendly illustrations", "Easy to print at home"],
  },
  "moneyflow-budget-planner": {
    headline: "Give every rupee a clear job.",
    description: "MoneyFlow is a manual-entry budget workbook for Excel and Google Sheets. Track income, expenses, refunds and savings transfers, compare planned budgets with actual spending, and follow savings goals from one dashboard.",
    highlights: [
      "Monthly dashboard with income, expenses and savings rate",
      "Track up to 5,000 transactions",
      "Set category budgets and spot overspending",
      "Track savings goals and emergency-fund targets",
      "Monthly spending insights and charts",
      "Excel workbook plus Quick Start Guide PDF",
      "No bank connection or account required",
    ],
  },
  "everyday-ai-prompt-pack": {
    headline: "Stop staring at a blank chat box.",
    description: "A collection of practical prompts you can copy, adapt and use for work, research, planning, writing and everyday problem solving.",
    highlights: ["Copy-and-use prompt library", "Work and productivity prompts", "Research and learning prompts", "Everyday life problem-solving prompts"],
  },
};

export function ProductDetailPage({
  product,
  onBack,
  onPrimaryAction,
  onAlreadyPurchased,
}: {
  product: Product;
  onBack: () => void;
  onPrimaryAction?: () => void;
  onAlreadyPurchased?: () => void;
}) {
  const isParking = product.slug === "smart-parking-sticker";
  const { store } = useTagStore();
  // The lowest price sold here, or India's if nothing is on sale in this country (checkout explains that).
  const onSale = TAGS ? [store.products.digital, store.products.physical].filter((x) => x.on).map((x) => x.price) : [];
  const stickerPrice = onSale.length ? formatMoney(Math.min(...onSale), store.currency) : "₹99";
  const [ticketDesigns, setTicketDesigns] = useState<{ src: string; label: string }[]>(() => TAG_DESIGNS.map((d) => ({ src: "", label: d.label })));

  useEffect(() => {
    if (!isParking || !TAGS) return;
    let active = true;
    Promise.all(TAG_DESIGNS.map(async (d) => ({ src: await buildStickerForUrl(tagDemoUrl(), d.theme), label: d.label })))
      .then((designs) => active && setTicketDesigns(designs))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isParking]);

  useEffect(() => {
    if (!isParking) return;
    trackMetaEvent("ViewContent", {
      value: 99,
      currency: "INR",
      content_name: "Smart Car Parking Sticker",
      content_type: "product",
    });
  }, [isParking, product.slug]);
  const detail = isParking ? parkingDetails : productDetails[product.slug] ?? {
    headline: product.shortDescription,
    description: product.shortDescription,
    highlights: ["Practical and easy to use", "Designed for everyday use", "Instant digital access"],
  };

  if (isParking) {
    return (
      <div className="min-h-screen bg-[#f4f8f7]">
        <main className="mx-auto max-w-7xl">
          <section className="relative isolate min-h-[660px] overflow-hidden bg-[#03151c] text-white sm:min-h-[730px] lg:min-h-[680px]">
            <div
              className="absolute inset-0 bg-[#03151c] bg-no-repeat lg:left-[42%]"
              style={{ backgroundImage: `url(${option2CarUrl})`, backgroundSize: "cover", backgroundPosition: "center center" }}
            />
            <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(3,21,28,0.88)_0%,rgba(3,21,28,0.48)_48%,rgba(3,21,28,0.7)_100%)] lg:bg-[linear-gradient(90deg,rgba(3,21,28,0.99)_0%,rgba(3,21,28,0.94)_35%,rgba(3,21,28,0.52)_60%,rgba(3,21,28,0.12)_100%)]" />

            <div className="relative z-10 flex min-h-[660px] flex-col justify-center px-6 pb-8 pt-14 sm:min-h-[730px] sm:px-10 sm:pb-12 sm:pt-16 lg:min-h-[680px] lg:px-14 lg:py-14">
              <div className="max-w-[650px]">
                <div className="inline-flex items-center gap-2 rounded-full border border-emerald-300/70 bg-emerald-300/5 px-4 py-2 text-[11px] font-mono uppercase tracking-[0.22em] text-emerald-200">
                  <Sparkles size={13} /> Smart parking
                </div>

                <h1
                  className="mt-7 max-w-[650px] text-[2.8rem] font-bold leading-[0.98] tracking-[-0.055em] sm:text-5xl lg:text-[4.6rem]"
                  style={{ fontFamily: "'Bricolage Grotesque', sans-serif" }}
                >
                  <span className="block">Someone needs</span>
                  <span className="block">to reach you?</span>
                </h1>

                <p className="mt-6 max-w-[470px] text-[1.02rem] leading-7 text-slate-100 sm:text-lg">
                  <span className="block">Scan the sticker to contact</span>
                  <span className="block">the owner — without</span>
                  <span className="block">printing your phone number on the sticker.</span>
                </p>

                <div className="mt-8 grid w-full max-w-[300px] grid-cols-3 gap-0 sm:mt-7 sm:max-w-[400px]">
                  {[
                    { icon: QrCode, title: "Scan" },
                    { icon: MessageCircle, title: "Contact" },
                    { icon: Phone, title: "Reach You" },
                  ].map(({ icon: Icon, title }, index) => (
                    <div key={title} className="relative flex min-w-0 flex-col items-start text-left">
                      {index > 0 && <span className="absolute -left-6 top-5 text-xl font-medium text-white/80 sm:-left-7 sm:top-6">&gt;</span>}
                      <div className="flex h-14 w-14 items-center justify-center rounded-full border border-emerald-400/80 bg-[#06262a]/55 text-[#00e890] sm:h-16 sm:w-16">
                        <Icon size={21} />
                      </div>
                      <div className="mt-3 text-sm font-bold text-white sm:text-base">{title}</div>

                    </div>
                  ))}
                </div>

                <div className="mt-8 flex w-full max-w-[610px] items-center gap-3 sm:gap-6">
                  <button
                    type="button"
                    onClick={onPrimaryAction}
                    className="inline-flex min-h-[58px] min-w-0 flex-1 items-center justify-center gap-2 rounded-2xl bg-[#00d980] px-3 text-sm font-bold text-[#03121d] shadow-xl shadow-emerald-950/30 transition hover:bg-[#18e895] cursor-pointer sm:min-h-[62px] sm:px-5 sm:text-base"
                  >
                    {TAGS ? "Get My Sticker" : "Create My Sticker"} <ArrowRight size={19} />
                  </button>
                  <div className="shrink-0 border-l border-white/45 pl-3 sm:pl-6">
                    <div className="text-2xl font-bold text-white sm:text-3xl">{stickerPrice}</div>
                    <div className="mt-1 text-xs text-slate-300 sm:text-sm">one-time payment</div>
                  </div>
                </div>

                <p className="mt-5 flex items-center gap-2 text-xs leading-5 text-slate-200 sm:text-sm">
                  <Eye size={21} className="flex-shrink-0 text-emerald-200" />
                  {TAGS ? "Scan the sample sticker to see exactly what people will see." : "Preview your personalized sticker before you buy."}
                </p>

              </div>
            </div>
          </section>

          {onAlreadyPurchased && (
            <section className="border-b border-[#e6eee9] bg-white px-5 py-5 sm:px-8">
              <div className="mx-auto flex max-w-7xl flex-col items-center justify-center gap-2 text-center sm:flex-row sm:gap-3">
                <span className="text-sm text-[#6b7a99]">{TAGS ? "Already have a sticker?" : "Already purchased a sticker?"}</span>
                <button
                  type="button"
                  onClick={onAlreadyPurchased}
                  className="inline-flex items-center gap-1.5 text-sm font-bold text-[#008d50] hover:text-[#006e3e] cursor-pointer"
                >
                  {TAGS ? "Activate or manage it" : "Get your QR sticker"} <ArrowRight size={15} />
                </button>
              </div>
            </section>
          )}

          <section className="grid grid-cols-2 overflow-hidden rounded-b-[1.75rem] bg-white shadow-sm lg:grid-cols-4">
            {[
              { icon: ShieldCheck, title: "Keep your number off the sticker", text: "Your phone number is not printed on the sticker." },
              { icon: Clock3, title: "Quick & easy to use", text: TAGS ? "Buy in a minute, activate in another." : "Create, preview and order in minutes." },
              { icon: CarFront, title: "Perfect for parked cars", text: "Useful when your parked car needs attention." },
              { icon: ShieldCheck, title: "Simple, useful & safe", text: "No app is required to contact you." },
            ].map(({ icon: Icon, title, text }, index) => (
              <div
                key={title}
                className={
                  "flex flex-col items-center px-4 py-7 text-center sm:px-6 " +
                  (index < 2 ? "border-b border-[#e6eee9] lg:border-b-0 " : "") +
                  (index % 2 === 0 ? "border-r border-[#e6eee9] lg:border-r-0 " : "") +
                  (index > 0 ? "lg:border-l lg:border-[#e6eee9]" : "")
                }
              >
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#e7faf1] text-[#00a961]">
                  <Icon size={21} />
                </div>
                <div className="mt-4 text-sm font-bold leading-5 text-[#0f1523]">{title}</div>
                <div className="mt-1.5 max-w-[180px] text-xs leading-5 text-[#6b7a99]">{text}</div>
              </div>
            ))}
          </section>

          <section className="px-5 py-14 sm:px-8 sm:py-20">
            <div className="grid gap-8 lg:grid-cols-[0.8fr_1.2fr] lg:items-center">
              <div>
                <div className="text-xs font-mono uppercase tracking-widest text-[#008d50]">Choose your design</div>
                <h2 className="mt-2 text-3xl font-bold tracking-tight text-[#0f1523] sm:text-4xl" style={{ fontFamily: "'Bricolage Grotesque', sans-serif" }}>Stylish. Clear. Effective.</h2>
                <p className="mt-3 max-w-md text-sm leading-6 text-[#6b7a99]">Choose the design that fits your style. You can select your preferred version when you create your sticker.</p>
                <button type="button" onClick={onPrimaryAction} className="mt-6 inline-flex items-center gap-2 text-sm font-bold text-[#008d50] hover:text-[#006e3e] cursor-pointer">
                  Create your sticker <ArrowRight size={15} />
                </button>
              </div>
              <div className={`grid gap-4 sm:grid-cols-2 ${TAGS ? "" : "lg:grid-cols-3"}`}>
                {(TAGS ? ticketDesigns : [
                  { src: darkTemplateUrl, label: "Dark Design" },
                  { src: lightTemplateUrl, label: "Light Design" },
                  { src: physicalTemplateUrl, label: "Clean Design" },
                ]).map((item) => (
                  <div key={item.label} className="overflow-hidden rounded-3xl border border-[#dfe7e3] bg-white p-3 shadow-sm">
                    <div className={TAGS ? "flex aspect-[5/3] items-center justify-center rounded-2xl bg-[#eef1f5] p-4" : "overflow-hidden rounded-2xl bg-slate-100"}>
                      {item.src && <img src={item.src} alt={"Smart Parking Sticker — " + item.label} className={TAGS ? "max-h-full max-w-full" : "block h-auto w-full object-contain"} />}
                    </div>
                    <div className="px-2 pb-1 pt-3 text-sm font-semibold text-[#33405a]">{item.label}</div>
                  </div>
                ))}
              </div>
            </div>
          </section>

          <section className="mx-5 rounded-[2rem] bg-white p-7 shadow-sm sm:mx-8 sm:p-10">
            <div className="mx-auto max-w-3xl text-center">
              <div className="text-xs font-mono uppercase tracking-widest text-[#008d50]">How it works</div>
              <h2 className="mt-2 text-3xl font-bold tracking-tight text-[#0f1523] sm:text-4xl" style={{ fontFamily: "'Bricolage Grotesque', sans-serif" }}>Scan. Contact. Reach you.</h2>
              <p className="mt-3 text-sm leading-6 text-[#6b7a99]">A simple experience for you and the person who needs to reach you.</p>
            </div>
            <div className="mx-auto mt-9 grid max-w-5xl gap-4 md:grid-cols-3">
              {[
                { icon: QrCode, title: "Scan", text: "Someone scans the QR code on your parked-car sticker." },
                { icon: MessageCircle, title: "Contact", text: "The contact page opens in their browser, with no app required." },
                { icon: Phone, title: "Reach you", text: "They can call or email you with one tap." },
              ].map(({ icon: Icon, title, text }) => (
                <div key={title} className="rounded-3xl border border-[#e4e8f0] bg-[#f9fbfa] p-6">
                  <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#e7faf1] text-[#00a961]"><Icon size={20} /></div>
                  <h3 className="mt-5 text-lg font-bold text-[#0f1523]">{title}</h3>
                  <p className="mt-2 text-sm leading-6 text-[#6b7a99]">{text}</p>
                </div>
              ))}
            </div>
          </section>

          <section className="mx-5 mt-8 grid gap-8 sm:mx-8 lg:grid-cols-2">
            <div className="rounded-3xl bg-[#eefaf3] p-7 sm:p-9">
              <div className="text-xs font-mono uppercase tracking-widest text-[#008d50]">Before you buy</div>
              <h2 className="mt-2 text-2xl font-bold text-[#0f1523]" style={{ fontFamily: "'Bricolage Grotesque', sans-serif" }}>{TAGS ? "Try the sample sticker first." : "See your personalized sticker first."}</h2>
              <p className="mt-4 text-sm leading-7 text-[#6b7a99]">{TAGS ? "Every design comes with a sample QR. Scan it with your phone to see the page people get: Call, WhatsApp and an emergency contact." : "Enter your details, choose Light or Dark, and generate a live preview before you pay. Your preview QR is temporary and expires after 24 hours."}</p>
              <button type="button" onClick={onPrimaryAction} className="mt-6 inline-flex items-center gap-2 text-sm font-bold text-[#008d50] hover:text-[#006e3e] cursor-pointer">{TAGS ? "See the designs" : "Create my preview"} <ArrowRight size={15} /></button>
            </div>
            <div className="rounded-3xl border border-[#e4e8f0] bg-white p-7 shadow-sm sm:p-9">
              <div className="flex items-center gap-3 text-[#008d50]"><ShieldCheck size={19} /><span className="text-xs font-mono uppercase tracking-widest">Privacy</span></div>
              <h2 className="mt-3 text-2xl font-bold text-[#0f1523]" style={{ fontFamily: "'Bricolage Grotesque', sans-serif" }}>Your number isn't printed on the sticker.</h2>
              <p className="mt-4 text-sm leading-7 text-[#6b7a99]">{TAGS ? "The sticker contains only a QR code. You choose what the scan page shows (Call, WhatsApp, an emergency contact) and can change or turn it off anytime." : "The sticker contains a QR code. When someone scans it, the contact page gives them one-tap options to call or email you."}</p>
            </div>
          </section>

          <section className="px-5 py-14 sm:px-8 sm:py-20">
            <div className="grid gap-8 lg:grid-cols-2">
              <div>
                <div className="text-xs font-mono uppercase tracking-widest text-[#4f46e5]">What's included</div>
                <h2 className="mt-2 text-3xl font-bold text-[#0f1523]" style={{ fontFamily: "'Bricolage Grotesque', sans-serif" }}>Everything you need.</h2>
                <div className="mt-6 grid gap-3 sm:grid-cols-2">
                  {detail.highlights.slice(0, 6).map((item) => (
                    <div key={item} className="flex gap-3 rounded-2xl border border-[#e4e8f0] bg-white p-4 shadow-sm">
                      <Check size={16} className="mt-1 flex-shrink-0 text-[#00a961]" />
                      <span className="text-sm leading-6 text-[#45516a]">{item}</span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="rounded-3xl border border-[#e4e8f0] bg-white p-7 shadow-sm sm:p-9">
                <div className="text-xs font-mono uppercase tracking-widest text-[#4f46e5]">Simple purchase</div>
                <h2 className="mt-2 text-2xl font-bold text-[#0f1523]" style={{ fontFamily: "'Bricolage Grotesque', sans-serif" }}>{TAGS ? "Buy. Stick. Activate." : "Personalize. Preview. Buy."}</h2>
                <p className="mt-4 text-sm leading-7 text-[#6b7a99]">{TAGS ? "Pick a design and how many you need. After paying, scan your sticker, sign in with Google and add your vehicle number and phone. Buying for someone else? Share the activation link with them." : "Create your sticker first. You will see the personalized preview before the payment step."}</p>
                <button type="button" onClick={onPrimaryAction} className="mt-6 inline-flex items-center gap-2 rounded-2xl bg-[#00c878] px-5 py-3 text-sm font-bold text-[#03121d] hover:bg-[#18d688] cursor-pointer">{TAGS ? "Get My Sticker" : "Create My Sticker"} · {stickerPrice} <ArrowRight size={16} /></button>
              </div>
            </div>
          </section>

          <section className="mx-5 rounded-[2rem] border border-[#e4e8f0] bg-white p-7 shadow-sm sm:mx-8 sm:p-10">
            <div className="text-xs font-mono uppercase tracking-widest text-[#06b6d4]">FAQ</div>
            <div className="mt-6 grid gap-7 md:grid-cols-2">
              {[
                ...(TAGS
                  ? [
                      ["How do I set it up?", "Scan your sticker, sign in with Google and add your vehicle number and phone. It takes about a minute, and you can change the details anytime."],
                      ["Can I buy for family or a society?", "Yes. Buy as many as you need. You can activate them yourself or send each person their own activation link."],
                      ["Do I need an app?", "No. Scanning opens a normal web page, and setting up your sticker happens in the browser too."],
                      ["What if I sell my car or lose the sticker?", "Turn the sticker off from your dashboard. Scanning it will no longer show your details."],
                    ]
                  : [
                      ["Can I preview it before buying?", "Yes. Your personalized preview works for 24 hours, so you can see the design and scan the QR before purchasing."],
                      ["Do I need an app?", "No. The QR opens the contact page in a normal mobile browser."],
                      ["Can I choose the design?", "Yes. Every design is available as a downloadable SVG or as a printed physical sticker. Choose your design and version in the builder."],
                      ["What do I receive after purchase?", "You can choose a downloadable sticker or a printed physical sticker when you create your order."],
                    ]),
              ].map(([question, answer]) => (
                <div key={question}>
                  <h3 className="text-sm font-bold text-[#0f1523]">{question}</h3>
                  <p className="mt-2 text-sm leading-6 text-[#6b7a99]">{answer}</p>
                </div>
              ))}
            </div>
          </section>

          <section className="mx-5 mb-8 mt-8 rounded-[2rem] bg-[#06131e] px-6 py-9 text-center sm:mx-8 sm:px-10 sm:py-12">
            <div className="mx-auto max-w-2xl">
              <div className="text-3xl font-bold text-white sm:text-4xl" style={{ fontFamily: "'Bricolage Grotesque', sans-serif" }}>Ready to create yours?</div>
              <p className="mt-3 text-sm leading-6 text-slate-400">{TAGS ? "Buy now, activate in a minute." : "Personalize it, preview it, then decide."}</p>
              <button type="button" onClick={onPrimaryAction} className="mt-6 inline-flex items-center gap-2 rounded-2xl bg-[#00c878] px-7 py-3.5 text-sm font-bold text-[#03121d] hover:bg-[#18d688] cursor-pointer">{TAGS ? "Get My Sticker" : "Create My Sticker"} · {stickerPrice} <ArrowRight size={16} /></button>
            </div>
          </section>
        </main>
      </div>
    );
  }
  return (
    <div className="min-h-screen bg-[#f8f9fb] pt-16">
      <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8 lg:py-16">
        <button onClick={onBack} className="mb-8 inline-flex items-center gap-2 text-sm font-medium text-[#6b7a99] hover:text-[#0f1523] cursor-pointer">
          <ArrowLeft size={15} /> Back to products
        </button>
        <div className="grid gap-8 lg:grid-cols-[0.9fr_1.1fr] lg:items-start">
          <div className="lg:sticky lg:top-24">
            <div className={product.slug === "moneyflow-budget-planner" ? "relative aspect-[12/7] w-full overflow-hidden bg-[#073b36]" : "relative aspect-[4/3] overflow-hidden rounded-3xl border border-[#e4e8f0] bg-[#f3f5f9] p-6 shadow-sm sm:p-5"}>
              {product.slug === "moneyflow-budget-planner" ? (
                <img src={moneyFlowPreviewUrl} alt="MoneyFlow Global Budget Planner dashboard preview" className="absolute inset-0 block h-full w-full object-fill" />
              ) : (
                <div className="relative flex h-full w-full items-center justify-center overflow-hidden rounded-2xl px-8 text-center shadow-xl" style={{ background: `linear-gradient(145deg, ${product.coverAccent}, #0f1523)` }}>
                  <div className="absolute -right-16 -top-16 h-44 w-44 rounded-full bg-white/10" />
                  <div className="absolute -bottom-16 -left-12 h-48 w-48 rounded-full bg-white/10" />
                  <div className="relative whitespace-pre-line text-3xl font-bold leading-tight tracking-tight text-white sm:text-4xl" style={{ fontFamily: "'Bricolage Grotesque', sans-serif" }}>{product.coverLabel}</div>
                </div>
              )}
            </div>
          </div>
          <section>
            <div className="mb-5 flex flex-wrap items-center gap-2 text-xs font-mono uppercase tracking-wider">
              <span className="text-[#4f46e5]">{product.category}</span><span className="text-[#c4cad9]">·</span><span className="text-[#6b7a99]">{typeLabels[product.type]}</span>
              {product.badge && <><span className="text-[#c4cad9]">·</span><span className="rounded-full bg-[#eef0fd] px-2.5 py-1 text-[#4f46e5]">{product.badge}</span></>}
            </div>
            <h1 className="text-4xl font-bold leading-tight tracking-tight text-[#0f1523] sm:text-5xl" style={{ fontFamily: "'Bricolage Grotesque', sans-serif" }}>{product.name}</h1>
            <p className="mt-5 text-xl leading-relaxed text-[#4f46e5]">{detail.headline}</p>
            <p className="mt-5 text-base leading-7 text-[#6b7a99]">{detail.description}</p>
            <div className="mt-8 rounded-3xl border border-[#e4e8f0] bg-white p-6 shadow-sm">
              <div className="flex flex-wrap items-end justify-between gap-5">
                <div><div className="text-xs font-mono uppercase tracking-widest text-[#6b7a99]">Digital product</div><div className="mt-1 flex items-baseline gap-2 text-3xl font-bold text-[#0f1523]">{product.isFree ? "FREE" : `₹${product.price.toLocaleString("en-IN")}`}{product.originalPrice && <span className="text-base font-medium text-[#8b95aa] line-through">₹{product.originalPrice.toLocaleString("en-IN")}</span>}</div></div>
                {product.slug === "moneyflow-budget-planner" && onPrimaryAction ? (
                  <button type="button" onClick={onPrimaryAction} className="inline-flex items-center gap-2 rounded-2xl bg-[#0f766e] px-6 py-3.5 text-sm font-semibold text-white shadow-lg shadow-teal-900/15 transition hover:bg-[#115e59]">Get MoneyFlow <ArrowRight size={16} /></button>
                ) : (
                  <button type="button" disabled title="Checkout is not configured for this product yet." className="inline-flex cursor-not-allowed items-center gap-2 rounded-2xl bg-[#d9ddea] px-6 py-3.5 text-sm font-semibold text-[#7a849b]">Get this product <Sparkles size={15} /></button>
                )}
              </div>

            </div>
            {product.slug === "moneyflow-budget-planner" && (
              <section aria-label="MoneyFlow dashboard preview" className="mt-10 overflow-hidden rounded-3xl border border-[#d8e8e4] bg-[#f1f8f6] p-4 shadow-sm sm:p-7">
                <div className="mx-auto max-w-3xl rounded-2xl border border-[#dce7e4] bg-white p-4 shadow-xl shadow-teal-950/5 sm:p-6">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                    <div><div className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#0f766e]">MONEYFLOW</div><div className="mt-1 text-lg font-bold text-slate-900">Your money at a glance</div></div>
                    <span className="rounded-full bg-teal-50 px-3 py-1 text-xs font-semibold text-teal-800">Monthly overview</span>
                  </div>
                  <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {[
                      { label: "Income", value: "₹80,000", color: "text-slate-900" },
                      { label: "Expenses", value: "₹46,500", color: "text-slate-900" },
                      { label: "Savings", value: "₹33,500", color: "text-[#0f766e]" },
                      { label: "Savings rate", value: "41.9%", color: "text-[#0f766e]" },
                    ].map((metric) => <div key={metric.label} className="rounded-xl border border-slate-100 bg-slate-50 p-3"><div className="text-[11px] text-slate-500">{metric.label}</div><div className={`mt-1 text-lg font-bold ${metric.color}`}>{metric.value}</div></div>)}
                  </div>
                  <div className="mt-4 grid gap-4 sm:grid-cols-[1.2fr_0.8fr]">
                    <div className="rounded-xl border border-slate-100 p-4"><div className="text-xs font-semibold text-slate-700">Planned vs actual spending</div><div className="mt-4 space-y-3">
                      {[
                        { label: "Housing", width: "72%", amount: "₹18,000" },
                        { label: "Food", width: "58%", amount: "₹7,200" },
                        { label: "Transport", width: "44%", amount: "₹3,600" },
                        { label: "Lifestyle", width: "31%", amount: "₹2,900" },
                      ].map((item) => <div key={item.label}><div className="mb-1 flex items-center justify-between gap-2 text-[11px] text-slate-500"><span>{item.label}</span><span>{item.amount}</span></div><div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-[#0f766e]" style={{ width: item.width }} /></div></div>)}
                    </div></div>
                    <div className="rounded-xl border border-slate-100 p-4"><div className="text-xs font-semibold text-slate-700">Savings goal</div><div className="mt-5 flex justify-center"><div className="flex h-28 w-28 items-center justify-center rounded-full border-[10px] border-[#d6efea] border-t-[#0f766e] border-r-[#0f766e]"><div className="text-center"><div className="text-xl font-bold text-slate-900">68%</div><div className="text-[10px] text-slate-500">of target</div></div></div></div><div className="mt-4 text-center text-xs text-slate-500">Emergency fund progress</div></div>
                  </div>
                  <div className="mt-4 rounded-xl bg-[#e7f5f1] p-3 text-xs leading-5 text-[#115e59]"><strong>Next best action:</strong> Review your highest-spend categories and move any unallocated money toward a savings goal.</div>
                </div>
                <p className="mt-3 text-center text-[11px] text-slate-500">Illustrative dashboard preview — sample figures, not from a live account.</p>
              </section>
            )}
            <div className="mt-10"><h2 className="text-2xl font-bold text-[#0f1523]" style={{ fontFamily: "'Bricolage Grotesque', sans-serif" }}>What you get</h2><div className="mt-5 grid gap-3 sm:grid-cols-2">{detail.highlights.map((item) => <div key={item} className="flex gap-3 rounded-2xl border border-[#e4e8f0] bg-white p-4 shadow-sm"><div className="mt-0.5 flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-600"><Check size={14} /></div><span className="text-sm leading-6 text-[#45516a]">{item}</span></div>)}</div></div>
            <div className="mt-8 grid gap-3 sm:grid-cols-2"><div className="flex items-center gap-3 rounded-2xl bg-[#eef0fd] p-4"><FileText size={18} className="text-[#4f46e5]" /><span className="text-sm font-medium text-[#33405a]">Digital delivery</span></div><div className="flex items-center gap-3 rounded-2xl bg-[#eef0fd] p-4"><ShieldCheck size={18} className="text-[#4f46e5]" /><span className="text-sm font-medium text-[#33405a]">Simple, transparent pricing</span></div></div>
          </section>
        </div>
      </main>
    </div>
  );
}
