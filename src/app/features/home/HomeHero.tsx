import { useEffect, useId, useRef, useState } from "react";
import { ArrowRight, Baby, Calculator, Car, FileSearch, Flame, HeartPulse, Lightbulb, MessageCircle, Phone, Target, Wallet, Youtube } from "lucide-react";
import type { ToolId } from "../../utils/routes";
import { detectVisitorCurrency } from "../../utils/visitorCurrency";
import { products } from "../../data/products/products";
import { formatMoney, useTagStore } from "../parking/tags";
import carUrl from "../products/assets/option2-car-hero.webp?url";
import moneyFlowUrl from "../products/assets/moneyflow-dashboard-preview.svg?url";

const DISPLAY = { fontFamily: "'Bricolage Grotesque', sans-serif" };
const GROWTH = 0.1;
const SLIDES = [
  { id: "sticker", tab: "Car sticker" },
  { id: "money", tab: "Money growth" },
  { id: "budget", tab: "Budget planner" },
] as const;
type SlideId = (typeof SLIDES)[number]["id"];

type Props = {
  onTool: (id: ToolId) => void;
  onProduct: (slug: string) => void;
  onAllTools: () => void;
  onAllProducts: () => void;
};

export function HomeHero({ onTool, onProduct, onAllTools, onAllProducts }: Props) {
  const { store } = useTagStore();
  // Until the real price loads, only visitors in India see the India price.
  const known = store.countries.length > 0 || detectVisitorCurrency() === "INR";
  const offer = store.products.digital.on ? store.products.digital : store.products.physical;
  const stickerPrice = known && offer.on ? formatMoney(offer.price, store.currency) : "";
  const [slide, setSlide] = useState<SlideId>("sticker");
  const [auto, setAuto] = useState(true);
  const box = useRef<HTMLDivElement>(null);
  const tabsId = useId();

  // Moves on by itself until someone touches it. Never for people who ask for less motion, or off screen.
  useEffect(() => {
    if (!auto || !box.current || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let seen = false;
    const watch = new IntersectionObserver(([entry]) => { seen = entry.isIntersecting; }, { threshold: 0.4 });
    watch.observe(box.current);
    const timer = window.setInterval(() => {
      if (seen && !document.hidden) setSlide((now) => SLIDES[(SLIDES.findIndex((s) => s.id === now) + 1) % SLIDES.length].id);
    }, 6500);
    return () => { watch.disconnect(); window.clearInterval(timer); };
  }, [auto]);

  const budgetPrice = `₹${products.find((p) => p.slug === "moneyflow-budget-planner")?.price ?? ""}`;
  const ebookPrice = detectVisitorCurrency() === "INR" ? `₹${products.find((p) => p.slug === "digital-product-playbook")?.price ?? ""}` : "$9.99";
  const needs = [
    { text: "Let people reach me about my car", name: "Parking Sticker", price: stickerPrice, icon: Car, go: () => onProduct("smart-parking-sticker") },
    { text: "See when I can stop working", name: "FIRE Calculator", icon: Flame, go: () => onTool("fire") },
    { text: "Save for a house, car or trip", name: "Goal Planner", icon: Target, go: () => onTool("goal") },
    { text: "Know where my money goes", name: "Budget Planner", price: budgetPrice, icon: Wallet, go: () => onProduct("moneyflow-budget-planner") },
    { text: "Improve my resume", name: "Resume Checker", icon: FileSearch, go: () => onTool("ats") },
    { text: "Get more views on Shorts", name: "Shorts Checker", icon: Youtube, go: () => onTool("shorts") },
    { text: "Find something to sell online", name: "35+ Product Ideas", price: ebookPrice, icon: Lightbulb, go: () => onProduct("digital-product-playbook") },
    { text: "Read my child a bedtime story", name: "Mira and the Mermaid", price: "Amazon", icon: Baby, go: () => onProduct("mira-and-the-moonlit-mermaid") },
    { text: "Check if my weight is healthy", name: "BMI Calculator", icon: HeartPulse, go: () => onTool("bmi") },
    { text: "Change kg to pounds, cm to feet", name: "Unit Converter", icon: Calculator, go: () => onTool("unit") },
  ];

  return (
    <>
      <section className="bg-[#eef0f8]">
        <div className="mx-auto grid max-w-7xl items-center gap-7 px-4 py-8 sm:px-6 sm:py-12 lg:grid-cols-[5fr_7fr] lg:gap-12 lg:px-8 lg:py-16">
          <div>
            <h1 className="text-balance text-[2.5rem] font-bold leading-[1.04] tracking-tight text-[#0f1523] sm:text-6xl" style={DISPLAY}>
              Everyday problems, solved simply.
            </h1>
            <p className="mt-4 max-w-lg text-base leading-relaxed text-[#4d5a78] sm:text-lg">
              Smart tools for your car, money and family. Many are free, with no sign-up.
            </p>
            <div className="mt-6 flex gap-3">
              <button onClick={onAllProducts} className="min-h-12 flex-1 cursor-pointer rounded-2xl bg-[#4f46e5] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#4338ca] sm:flex-none sm:px-7">See products</button>
              <button onClick={onAllTools} className="min-h-12 flex-1 cursor-pointer rounded-2xl border border-[#c9d0e2] bg-white px-5 text-sm font-semibold text-[#0f1523] transition-colors hover:border-[#4f46e5] sm:flex-none sm:px-7">Use free tools</button>
            </div>
          </div>

          <div ref={box} onPointerDown={() => setAuto(false)} onFocus={() => setAuto(false)} className="overflow-hidden rounded-3xl bg-white shadow-xl shadow-indigo-950/10">
            <div role="tablist" aria-label="Try it" className="grid grid-cols-3 gap-1 p-2">
              {SLIDES.map((s) => (
                <button key={s.id} role="tab" id={`${tabsId}-${s.id}`} aria-selected={slide === s.id} aria-controls={`${tabsId}-panel`} onClick={() => { setAuto(false); setSlide(s.id); }}
                  className={`min-h-11 cursor-pointer rounded-2xl px-1 text-[13px] font-semibold transition-colors sm:text-sm ${slide === s.id ? "bg-[#0f1523] text-white" : "text-[#4d5a78] hover:bg-[#f1f3f8]"}`}>
                  {s.tab}
                </button>
              ))}
            </div>
            <div role="tabpanel" id={`${tabsId}-panel`} aria-labelledby={`${tabsId}-${slide}`} key={slide} className="home-slide h-[400px] sm:h-[460px]">
              {slide === "sticker" && <StickerSlide price={stickerPrice} onOpen={() => onProduct("smart-parking-sticker")} />}
              {slide === "money" && <MoneySlide onOpen={() => onTool("fire")} />}
              {slide === "budget" && <BudgetSlide price={budgetPrice} onOpen={() => onProduct("moneyflow-budget-planner")} />}
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
        <h2 className="mb-6 text-3xl font-bold text-[#0f1523] sm:text-4xl" style={DISPLAY}>What do you want to do?</h2>
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-5">
          {needs.map(({ text, name, price, icon: Icon, go }) => (
            <button key={name} onClick={go} className="group flex min-h-[158px] cursor-pointer flex-col rounded-2xl border border-[#dfe4ef] bg-white p-4 text-left transition-colors hover:border-[#4f46e5]">
              <span className="flex items-center justify-between">
                <Icon size={22} className="text-[#4f46e5]" aria-hidden="true" />
                <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${price === undefined ? "bg-[#d9f5e6] text-[#0b6b43]" : "bg-[#eef0f8] text-[#38435e]"}`}>{price === undefined ? "Free" : price || "Product"}</span>
              </span>
              <span className="mt-3 text-[15px] font-semibold leading-snug text-[#0f1523]">{text}</span>
              <span className="mt-auto pt-2 text-[13px] text-[#5d6b89] group-hover:text-[#4f46e5]">{name}</span>
            </button>
          ))}
        </div>
      </section>
    </>
  );
}

const go = "inline-flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-2xl px-5 text-sm font-semibold transition-colors";

/** The real product, showing what happens: a scan, then the owner's contact page. */
function StickerSlide({ price, onOpen }: { price: string; onOpen: () => void }) {
  return (
    <div className="relative h-full overflow-hidden bg-[#0b1420]">
      <img src={carUrl} alt="Smart Parking Sticker on a car window" className="absolute inset-0 h-full w-full object-cover object-[50%_78%]" />
      <div className="absolute inset-0 bg-gradient-to-t from-[#0b1420]/85 via-transparent to-transparent" />
      <div className="home-phone absolute left-4 top-4 w-[190px] rounded-2xl bg-white p-3.5 shadow-2xl sm:left-8 sm:top-8 sm:w-[236px] sm:p-5" aria-hidden="true">
        <p className="text-[11px] font-medium text-[#5d6b89] sm:text-xs">Someone scans it and sees</p>
        <p className="mt-0.5 text-lg font-bold text-[#0f1523] sm:text-xl" style={DISPLAY}>DL01AB1234</p>
        <span className="home-call mt-3 flex items-center justify-center gap-2 rounded-xl bg-[#0f1523] py-2.5 text-[13px] font-semibold text-white"><Phone size={15} /> Call owner</span>
        <span className="mt-2 flex items-center justify-center gap-2 rounded-xl bg-[#15803d] py-2.5 text-[13px] font-semibold text-white"><MessageCircle size={15} /> WhatsApp owner</span>
      </div>
      <div className="absolute inset-x-4 bottom-4 flex items-center justify-between gap-3 sm:inset-x-8 sm:bottom-7">
        <p className="text-[15px] font-semibold leading-snug text-white sm:text-lg">Blocking someone?<br />They can reach you.</p>
        <button onClick={onOpen} className={`${go} shrink-0 bg-[#c6f432] text-[#0f1523] hover:bg-[#d5fa5c]`}>Get it{price ? ` · ${price}` : ""} <ArrowRight size={16} /></button>
      </div>
    </div>
  );
}

/** A small calculator that works right here. */
function MoneySlide({ onOpen }: { onOpen: () => void }) {
  const inr = detectVisitorCurrency() === "INR";
  const [monthly, setMonthly] = useState(inr ? 10_000 : 300);
  const [years, setYears] = useState(20);
  const worth = (y: number) => { const r = GROWTH / 12, n = y * 12; return monthly * ((Math.pow(1 + r, n) - 1) / r) * (1 + r); };
  const money = (n: number) => {
    if (!inr) return n >= 1e6 ? `$${(n / 1e6).toFixed(2)} million` : `$${Math.round(n).toLocaleString("en-US")}`;
    return n >= 1e7 ? `₹${(n / 1e7).toFixed(2)} crore` : n >= 1e5 ? `₹${(n / 1e5).toFixed(1)} lakh` : `₹${Math.round(n).toLocaleString("en-IN")}`;
  };
  const steps = Array.from({ length: 10 }, (_, i) => ((i + 1) * years) / 10);
  const top = worth(years);
  return (
    <div className="flex h-full flex-col bg-[#4f46e5] p-5 text-white sm:p-8">
      <p className="text-sm text-indigo-100 sm:text-base">Save {money(monthly)} a month for {years} years and you could have</p>
      <p className="mt-1 text-[2.4rem] font-bold leading-none tracking-tight sm:text-6xl" style={DISPLAY} aria-live="polite">{money(top)}</p>
      <div className="mt-4 flex min-h-0 flex-1 items-end gap-1.5 sm:gap-2" aria-hidden="true">
        {steps.map((y, i) => (
          <div key={i} className="home-bar flex h-full flex-1 flex-col justify-end overflow-hidden rounded-t-md" style={{ animationDelay: `${i * 45}ms` }}>
            <div className="rounded-t-md bg-[#c6f432] transition-all duration-300" style={{ height: `${((worth(y) - monthly * 12 * y) / top) * 100}%` }} />
            <div className="bg-white/90 transition-all duration-300" style={{ height: `${((monthly * 12 * y) / top) * 100}%` }} />
          </div>
        ))}
      </div>
      <p className="mt-2 text-xs text-indigo-100"><b className="text-white">White:</b> what you put in. <b className="text-[#c6f432]">Green:</b> growth at 10% a year, which isn't guaranteed.</p>
      <div className="mt-3 grid grid-cols-2 gap-4">
        <label className="text-[13px] font-medium">Each month
          <input type="range" min={inr ? 1000 : 50} max={inr ? 100_000 : 3000} step={inr ? 1000 : 50} value={monthly} onChange={(e) => setMonthly(Number(e.target.value))} className="mt-1 block h-8 w-full accent-[#c6f432]" aria-valuetext={money(monthly)} />
        </label>
        <label className="text-[13px] font-medium">Years
          <input type="range" min={5} max={40} value={years} onChange={(e) => setYears(Number(e.target.value))} className="mt-1 block h-8 w-full accent-[#c6f432]" />
        </label>
      </div>
      <button onClick={onOpen} className={`${go} mt-2 bg-white text-[#0f1523] hover:bg-indigo-50`}>Plan it in the free calculator <ArrowRight size={16} /></button>
    </div>
  );
}

function BudgetSlide({ price, onOpen }: { price: string; onOpen: () => void }) {
  return (
    <div className="flex h-full flex-col justify-between bg-[#073b36] p-5 text-white sm:p-8">
      <div>
        <p className="text-2xl font-bold leading-tight sm:text-4xl" style={DISPLAY}>See where your money goes each month</p>
        <p className="mt-2 text-sm text-emerald-100 sm:text-base">A ready spreadsheet for Excel and Google Sheets.</p>
      </div>
      <img src={moneyFlowUrl} alt="MoneyFlow budget planner dashboard" className="home-sheet mx-auto w-full max-w-[430px] rounded-xl shadow-2xl" />
      <button onClick={onOpen} className={`${go} bg-white text-[#0f1523] hover:bg-emerald-50`}>Get MoneyFlow · {price} <ArrowRight size={16} /></button>
    </div>
  );
}
