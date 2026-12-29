import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Pause, Play, type LucideIcon } from "lucide-react";
import type { ToolId } from "../../utils/routes";
import { detectVisitorCurrency } from "../../utils/visitorCurrency";
import { products } from "../../data/products/products";
import { formatMoney, useTagStore } from "../parking/tags";
import carUrl from "../products/assets/option2-car-hero.webp?url";
import moneyFlowUrl from "../products/assets/moneyflow-dashboard-preview.svg?url";

const DISPLAY = { fontFamily: "'Bricolage Grotesque', sans-serif" };
const SCENE_MS = 5500;
const BARS = [6, 10, 15, 21, 29, 38, 50, 64, 81, 100];
const LINES = [60, 40, 92, 98, 78, 95, 88, 64, 96, 84, 90, 55];

type Tool = { id: ToolId; name: string; icon: LucideIcon; color: string; bg: string };
type Props = { tools: Tool[]; onTool: (id: ToolId) => void; onProduct: (slug: string) => void };

/** 10% a year, added monthly, for 20 years. */
const savings = (monthly: number) => {
  const r = 0.1 / 12;
  return monthly * ((Math.pow(1 + r, 240) - 1) / r) * (1 + r);
};

export function HomeHero({ tools, onTool, onProduct }: Props) {
  const inr = detectVisitorCurrency() === "INR";
  const { store } = useTagStore();
  // Until the real price loads, only visitors in India see the India price.
  const known = store.countries.length > 0 || inr;
  const offer = store.products.digital.on ? store.products.digital : store.products.physical;
  const stickerPrice = known && offer.on ? formatMoney(offer.price, store.currency) : "";
  const rupees = (slug: string) => `₹${products.find((p) => p.slug === slug)?.price ?? ""}`;
  const budgetPrice = rupees("moneyflow-budget-planner");

  const scenes: { tab: string; price: string; say: string; action: string; go: () => void; bg: string; art: ReactNode }[] = [
    {
      tab: "Car sticker", price: stickerPrice || "Product", say: "Blocking someone? They can reach you.", action: "Get the sticker", go: () => onProduct("smart-parking-sticker"), bg: "#0b1420",
      art: <img src={carUrl} alt="Smart Parking Sticker on a car window" className="hero-zoom absolute inset-x-0 bottom-0 h-[130%] w-full object-cover object-[88%_100%] md:h-full lg:object-[50%_78%]" />,
    },
    {
      tab: "Savings", price: "Free",
      say: inr ? `₹10,000 a month can grow to ₹${(savings(10_000) / 1e5).toFixed(1)} lakh*` : `$300 a month can grow to $${(Math.round(savings(300) / 100) * 100).toLocaleString("en-US")}*`,
      action: "Try it free", go: () => onTool("fire"), bg: "#4f46e5",
      art: (
        <div className="flex h-full w-full items-end gap-2 lg:gap-3.5">
          {BARS.map((h, i) => <span key={h} className="hero-bar flex-1 rounded-t-md bg-[#c6f432]" style={{ height: `${h}%`, animationDelay: `${i * 60}ms` }} />)}
        </div>
      ),
    },
    {
      tab: "Budget", price: budgetPrice, say: "See where your money goes each month.", action: "Get the planner", go: () => onProduct("moneyflow-budget-planner"), bg: "#073b36",
      art: <img src={moneyFlowUrl} alt="MoneyFlow budget planner" className="m-auto max-h-full max-w-full -rotate-[4deg] rounded-2xl shadow-[0_24px_50px_#0007]" />,
    },
    {
      tab: "Resume", price: "Free", say: "Check your resume before you apply.", action: "Check it free", go: () => onTool("ats"), bg: "#c2334d",
      art: (
        <div className="relative m-auto aspect-[4/5] h-[94%] max-h-[380px] rotate-[4deg]" aria-hidden="true">
          <div className="relative h-full overflow-hidden rounded-lg bg-white p-4 shadow-[0_24px_50px_#0006] lg:p-6">
            {LINES.map((w, i) => <span key={i} className="mb-3 block h-2 rounded bg-[#d5dae6] lg:mb-4 lg:h-2.5" style={{ width: `${w}%` }} />)}
            <span className="hero-scan absolute inset-x-0 top-0 h-1 bg-[#4f46e5] shadow-[0_0_14px_4px_#4f46e580]" />
          </div>
          <div className="absolute -bottom-2 -right-16 grid h-[104px] w-[104px] -rotate-[4deg] place-content-center rounded-full bg-[#c6f432] text-center text-[13px] leading-tight text-[#0f1523] lg:h-32 lg:w-32">
            <b className="text-4xl leading-none" style={DISPLAY}>78</b>example score
          </div>
        </div>
      ),
    },
  ];

  const [scene, setScene] = useState(0);
  const [chosen, setChosen] = useState(false);
  const [paused, setPaused] = useState(() => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [touching, setTouching] = useState(false);
  const [visible, setVisible] = useState(true);
  const box = useRef<HTMLElement>(null);
  const moving = !paused && !chosen && visible;

  useEffect(() => {
    if (!box.current) return;
    const watch = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { threshold: 0.3 });
    watch.observe(box.current);
    return () => watch.disconnect();
  }, []);

  useEffect(() => {
    if (!moving) return;
    const timer = window.setTimeout(() => setScene((now) => (now + 1) % 4), SCENE_MS);
    return () => window.clearTimeout(timer);
  }, [moving, scene]);

  const now = scenes[scene];
  const strip = [
    { name: "Car sticker", tag: stickerPrice || "Product", img: carUrl, pos: "88% 74%", go: () => onProduct("smart-parking-sticker") },
    ...tools.slice(0, 2).map(toolCard),
    { name: "Budget planner", tag: budgetPrice, img: moneyFlowUrl, pos: "0 50%", go: () => onProduct("moneyflow-budget-planner") },
    ...tools.slice(4, 6).map(toolCard),
    { name: "35+ product ideas", tag: inr ? rupees("digital-product-playbook") : "$9.99", img: "/images/digital-product-playbook-cover.webp", pos: "50% 10%", go: () => onProduct("digital-product-playbook") },
    ...tools.slice(2, 4).map(toolCard),
    { name: "Mermaid storybook", tag: "Amazon", img: "https://images-na.ssl-images-amazon.com/images/P/B0HTF4NYGF.01._SCLZZZZZZZ_.jpg", pos: "50% 55%", go: () => onProduct("mira-and-the-moonlit-mermaid") },
  ];
  function toolCard(t: Tool) {
    return { name: t.name.replace("YouTube ", "").replace("ATS ", ""), tag: "Free", icon: t.icon, color: t.color, bg: t.bg, go: () => onTool(t.id) };
  }

  const row = (copy: boolean) => (
    <div className="flex gap-2.5 pr-2.5" aria-hidden={copy || undefined}>
      {strip.map((item) => (
        <button key={item.name} onClick={item.go} tabIndex={copy ? -1 : undefined} className="flex h-[68px] shrink-0 cursor-pointer items-center gap-3 rounded-2xl bg-white p-2 pr-4 text-left transition-colors hover:bg-[#f1f0ff]">
          {"img" in item
            ? <img src={item.img} alt="" className="h-[52px] w-[52px] rounded-xl object-cover" style={{ objectPosition: item.pos }} />
            : <span className="grid h-[52px] w-[52px] place-items-center rounded-xl" style={{ backgroundColor: item.bg }}><item.icon size={24} style={{ color: item.color }} aria-hidden="true" /></span>}
          <span className="whitespace-nowrap text-sm font-semibold leading-tight text-[#0f1523]">
            {item.name}
            <span className={`mt-1 block text-[13px] ${item.tag === "Free" ? "text-[#0b6b43]" : "text-[#4f46e5]"}`}>{item.tag}</span>
          </span>
        </button>
      ))}
    </div>
  );

  return (
    <section ref={box} aria-label="Tools and products">
      <div className="relative h-[calc(100svh-156px)] max-h-[780px] min-h-[580px] overflow-hidden text-white">
        {scenes.map((s, i) => (
          <div key={s.tab} className={`absolute inset-0 transition-opacity duration-700 ${i === scene ? "opacity-100" : "opacity-0"}`} style={{ backgroundColor: s.bg }} aria-hidden={i !== scene}>
            {i === 0 && <div className="absolute inset-0" key={scene === 0 ? "on" : "off"}>{s.art}</div>}
            <div className="absolute inset-0" style={{ background: i === 0 ? "linear-gradient(#070b14c7, #070b1480 38%, transparent 56%, transparent 62%, #070b14e6)" : "linear-gradient(transparent 58%, #070b1499)" }} />
          </div>
        ))}

        <div className="relative mx-auto flex h-full max-w-7xl flex-col px-4 pb-4 pt-6 sm:px-6 lg:px-8 lg:pb-6 lg:pt-14">
          <h1 className="max-w-2xl text-balance text-[clamp(2.2rem,11.8vw,3.4rem)] font-bold leading-none tracking-[-0.025em] lg:text-[5.2rem]" style={DISPLAY}>Everyday problems, solved simply.</h1>
          <p className="mt-3 text-[15px] font-medium sm:text-lg lg:mt-5 lg:text-xl">Smart tools for your car, money and family.</p>

          {/* The picture gets the space left between the words: in the middle on phones, on the right on computers. */}
          <div className="min-h-0 flex-1 py-4 lg:absolute lg:bottom-[190px] lg:left-[52%] lg:right-8 lg:top-10 lg:py-0">
            {scene > 0 && <div key={scene} className="hero-in flex h-full">{now.art}</div>}
          </div>

          <div className="relative z-10 flex min-h-[76px] items-center justify-between gap-3 lg:mt-auto lg:min-h-0 lg:justify-start lg:gap-7">
            <p className="text-[17px] font-semibold leading-snug lg:text-[22px]" aria-live={chosen ? "polite" : "off"}>
              {now.say}
              {scene === 1 && <span className="mt-1 block text-[13px] font-normal">*In 20 years at 10% a year. Not guaranteed.</span>}
            </p>
            <button onClick={now.go} className="min-h-12 shrink-0 cursor-pointer rounded-full bg-[#c6f432] px-5 text-[15px] font-semibold text-[#0f1523] transition-colors hover:bg-[#d8fa6a]">{now.action}</button>
          </div>
          <div className="mt-4 grid grid-cols-4 gap-2 lg:gap-3">
            {scenes.map((s, i) => (
              <button key={s.tab} onClick={() => { setScene(i); setChosen(true); }} aria-pressed={i === scene} className="relative min-h-[52px] cursor-pointer pt-2.5 text-left text-sm font-semibold leading-tight">
                <span className="absolute inset-x-0 top-0 h-1 overflow-hidden rounded-full bg-white/35">
                  {i === scene && <span key={String(moving)} className={`block h-full w-full rounded-full bg-white ${moving ? "hero-fill" : ""}`} style={{ animationDuration: `${SCENE_MS}ms` } as CSSProperties} />}
                </span>
                {s.tab}<span className="mt-0.5 block text-[13px] font-normal">{s.price}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="relative bg-[#dcd8ff]">
        <div className={`hero-strip overflow-hidden py-3 ${paused || touching || !visible ? "hero-hold" : ""}`} onTouchStart={() => setTouching(true)} onTouchEnd={() => setTouching(false)} onTouchCancel={() => setTouching(false)}>
          <div className="hero-lane flex w-max">{row(false)}{row(true)}</div>
        </div>
        <button onClick={() => { setPaused(!paused); if (paused) setChosen(false); }} aria-label={paused ? "Play movement" : "Pause movement"} className="absolute right-0 top-0 grid h-full w-12 cursor-pointer place-items-center bg-[#dcd8ff] text-[#0f1523]">
          {paused ? <Play size={18} aria-hidden="true" /> : <Pause size={18} aria-hidden="true" />}
        </button>
      </div>
    </section>
  );
}
