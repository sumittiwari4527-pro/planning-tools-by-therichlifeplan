import { useState } from "react";
import { Play } from "lucide-react";

export const VIDEO_ID = "i6mmE3hJtlA";
export const VIDEO_URL = `https://www.youtube.com/watch?v=${VIDEO_ID}`;
const IMG = "/images/shorts-checker";

/** YouTube player that only loads YouTube after a click (keeps the page fast; no cookies until play). */
export function VideoEmbed({ title }: { title: string }) {
  const [playing, setPlaying] = useState(false);
  return (
    <div className="relative w-full overflow-hidden rounded-2xl border border-[#e4e8f0] bg-black shadow-sm" style={{ aspectRatio: "16 / 9" }}>
      {playing ? (
        <iframe
          className="absolute inset-0 h-full w-full"
          src={`https://www.youtube-nocookie.com/embed/${VIDEO_ID}?autoplay=1&rel=0`}
          title={title}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
        />
      ) : (
        <button onClick={() => setPlaying(true)} className="group absolute inset-0 h-full w-full cursor-pointer" aria-label={`Play video: ${title}`}>
          <img src={`${IMG}/shorts-stuck-9-vs-3868.webp`} alt={title} width={1280} height={720} loading="lazy" className="h-full w-full object-cover" />
          <span className="absolute inset-0 flex items-center justify-center bg-black/10 group-hover:bg-black/20 transition-colors">
            <span className="flex h-16 w-24 items-center justify-center rounded-2xl bg-[#e11d48] shadow-lg group-hover:scale-105 transition-transform">
              <Play size={30} className="text-white fill-white" />
            </span>
          </span>
        </button>
      )}
    </div>
  );
}

/** The two real Shorts posted on the same day. */
export function SameDayShorts() {
  const items = [
    { src: `${IMG}/short-9-views.webp`, views: "9 views", label: "Asked for something", color: "text-rose-600", ring: "ring-rose-200" },
    { src: `${IMG}/short-3868-views.webp`, views: "3,868 views", label: "Gave one useful thing", color: "text-emerald-600", ring: "ring-emerald-300" },
  ];
  return (
    <figure className="bg-white rounded-3xl border border-[#e4e8f0] p-5 sm:p-7 shadow-sm">
      <div className="text-center text-sm font-semibold text-[#6b7a99] mb-4">Same channel · same day (31 Oct 2026)</div>
      <div className="grid grid-cols-2 gap-4 sm:gap-8 max-w-md mx-auto">
        {items.map((it) => (
          <div key={it.views} className="text-center">
            <div className={`rounded-2xl bg-[#0f1523] p-1.5 ring-4 ${it.ring}`}>
              <img src={it.src} alt={`YouTube Short thumbnail, ${it.views}`} width={360} height={540} loading="lazy" className="w-full rounded-xl" />
            </div>
            <div className={`mt-3 text-xl sm:text-2xl font-bold ${it.color}`}>{it.views}</div>
            <div className="text-xs text-[#6b7a99]">{it.label}</div>
          </div>
        ))}
      </div>
      <figcaption className="mt-4 text-center text-xs text-[#6b7a99]">Two of my real Shorts. The difference wasn't timing, length or hashtags.</figcaption>
    </figure>
  );
}

/** Median views: useful vs about-me Shorts. */
export function MedianBars() {
  const max = 144, h = 160;
  const bars = [
    { label: "Useful Shorts", v: 144, fill: "#10b981" },
    { label: "About me / asking", v: 17, fill: "#ef4444" },
  ];
  return (
    <figure className="bg-white rounded-2xl border border-[#e4e8f0] p-5">
      <figcaption className="text-sm font-semibold text-[#0f1523] mb-3">Median views per Short</figcaption>
      <svg viewBox="0 0 300 220" className="w-full h-auto" role="img" aria-label="Median views: useful Shorts 144, about-me Shorts 17">
        <line x1="20" y1="190" x2="280" y2="190" stroke="#0f1523" strokeWidth="2" />
        {bars.map((b, i) => {
          const bh = (b.v / max) * h, x = 50 + i * 130;
          return (
            <g key={b.label}>
              <rect x={x} y={190 - bh} width="70" height={bh} rx="8" fill={b.fill} />
              <text x={x + 35} y={182 - bh} textAnchor="middle" fontSize="22" fontWeight="800" fill={b.fill}>{b.v}</text>
              <text x={x + 35} y={210} textAnchor="middle" fontSize="12" fill="#6b7a99">{b.label}</text>
            </g>
          );
        })}
        <g transform="translate(215 60) rotate(-6)">
          <rect x="-34" y="-18" width="68" height="34" rx="8" fill="none" stroke="#10b981" strokeWidth="3" />
          <text x="0" y="7" textAnchor="middle" fontSize="18" fontWeight="800" fill="#10b981">8.5x</text>
        </g>
      </svg>
    </figure>
  );
}

/** Every Short as a square: green = crossed 1,000 views. */
export function WaffleGrid({ total = 83, hits = 8 }: { total?: number; hits?: number }) {
  return (
    <figure className="bg-white rounded-2xl border border-[#e4e8f0] p-5">
      <figcaption className="text-sm font-semibold text-[#0f1523] mb-3">All {total} Shorts, one square each</figcaption>
      <div className="grid grid-cols-[repeat(14,minmax(0,1fr))] gap-1" role="img" aria-label={`${hits} of ${total} Shorts crossed 1,000 views`}>
        {Array.from({ length: total }, (_, i) => (
          <div key={i} className={`aspect-square rounded-[3px] ${i < hits ? "bg-emerald-500" : "bg-[#dfe3ea]"}`} />
        ))}
      </div>
      <div className="mt-3 flex gap-4 text-xs text-[#6b7a99]">
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" /> 1,000+ views ({hits})</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-[#dfe3ea]" /> under 1,000 ({total - hits})</span>
      </div>
    </figure>
  );
}

/** New Short -> small test group -> swipe away (stops) or keep watching (shown to more people). */
export function StuckFunnel() {
  const person = (x: number, y: number, fill: string, k: string) => (
    <g key={k} transform={`translate(${x} ${y})`}>
      <circle cx="0" cy="-9" r="5" fill={fill} />
      <path d="M-9 8 a9 9 0 0 1 18 0 z" fill={fill} />
    </g>
  );
  const ring = Array.from({ length: 8 }, (_, i) => {
    const a = (i / 8) * Math.PI * 2;
    return person(250 + Math.cos(a) * 44, 110 + Math.sin(a) * 44, "#0f1523", `r${i}`);
  });
  const crowd = Array.from({ length: 24 }, (_, i) => person(470 + (i % 6) * 26, 60 + Math.floor(i / 6) * 32, "#10b981", `c${i}`));
  return (
    <figure className="bg-white rounded-3xl border border-[#e4e8f0] p-5 sm:p-7 shadow-sm my-6">
      <svg viewBox="0 0 640 230" className="w-full h-auto" role="img" aria-label="A new Short is shown to a small group first. If they swipe away it stops; if they keep watching it is shown to more people.">
        <rect x="30" y="50" width="80" height="128" rx="14" fill="#0f1523" />
        <rect x="40" y="62" width="60" height="70" rx="6" fill="#c7d2fe" />
        <rect x="40" y="142" width="60" height="8" rx="4" fill="#ffffff" opacity=".7" />
        <text x="70" y="205" textAnchor="middle" fontSize="14" fontWeight="700" fill="#0f1523">New Short</text>
        <path d="M125 114 H180" stroke="#0f1523" strokeWidth="4" markerEnd="url(#ah)" />
        {ring}
        <text x="250" y="205" textAnchor="middle" fontSize="14" fontWeight="700" fill="#0f1523">Small test group</text>
        <path d="M310 84 H420" stroke="#10b981" strokeWidth="4" markerEnd="url(#ahg)" />
        <text x="365" y="72" textAnchor="middle" fontSize="12" fontWeight="700" fill="#10b981">keep watching</text>
        <path d="M300 150 L360 182" stroke="#ef4444" strokeWidth="4" markerEnd="url(#ahr)" />
        <text x="392" y="202" textAnchor="middle" fontSize="12" fontWeight="700" fill="#ef4444">swipe away → stops</text>
        {crowd}
        <text x="535" y="205" textAnchor="middle" fontSize="14" fontWeight="700" fill="#10b981">Shown to more people</text>
        <defs>
          <marker id="ah" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto"><path d="M0 0 L8 4 L0 8 z" fill="#0f1523" /></marker>
          <marker id="ahg" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto"><path d="M0 0 L8 4 L0 8 z" fill="#10b981" /></marker>
          <marker id="ahr" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto"><path d="M0 0 L8 4 L0 8 z" fill="#ef4444" /></marker>
        </defs>
      </svg>
      <figcaption className="text-center text-xs text-[#6b7a99] mt-2">In simple terms: a Short has to win its first small audience before it reaches everyone else.</figcaption>
    </figure>
  );
}
