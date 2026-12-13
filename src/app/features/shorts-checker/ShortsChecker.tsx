import { useMemo, useState } from "react";
import {
  ArrowLeft, BarChart3, CheckCircle2, ChevronDown, ClipboardPaste, Download, Lightbulb, Plus, RotateCcw,
  ShieldCheck, Sparkles, Trash2, TrendingDown, TrendingUp, Users, XCircle, Youtube,
} from "lucide-react";
import { Bar, BarChart, Cell, LabelList, ResponsiveContainer, XAxis, YAxis } from "recharts";
import { analyze, parsePasted, toCsv, type Label, type ShortRow } from "./shortsLogic";
import { EXAMPLE_SHORTS } from "./exampleData";
import { SHORTS_FAQ } from "./shortsFaq";
import { MedianBars, SameDayShorts, StuckFunnel, VIDEO_URL, VideoEmbed, WaffleGrid } from "./ShortsGraphics";

const HEADING = { fontFamily: "'Bricolage Grotesque', sans-serif" };
const CHANNEL_URL = "https://www.youtube.com/@therichlifeplan";
const fmt = (n: number | null, digits = 0) => (n === null ? "—" : n.toLocaleString("en-US", { maximumFractionDigits: digits }));

let nextId = 1;
const blankRows = (n: number): ShortRow[] => Array.from({ length: n }, () => ({ id: nextId++, title: "", views: null, label: null }));

export function ShortsChecker({ onBack }: { onBack: () => void }) {
  const [rows, setRows] = useState<ShortRow[]>(() => blankRows(5));
  const [mode, setMode] = useState<"paste" | "type">("paste");
  const [pasteText, setPasteText] = useState("");
  const [pasteMsg, setPasteMsg] = useState("");
  const [isExample, setIsExample] = useState(false);

  const a = useMemo(() => analyze(rows), [rows]);

  const update = (id: number, patch: Partial<ShortRow>) => {
    setIsExample(false);
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const addParsed = () => {
    const parsed = parsePasted(pasteText);
    if (!parsed.length) {
      setPasteMsg("No titles with view counts found. Put one Short per line, like: My Short title, 1.2K views");
      return;
    }
    setIsExample(false);
    setRows((rs) => [...rs.filter((r) => r.title || r.views !== null), ...parsed.map((p) => ({ id: nextId++, title: p.title, views: p.views, label: null as Label }))]);
    setPasteMsg(`Added ${parsed.length} Short${parsed.length === 1 ? "" : "s"}. Now mark each one Yes or No below.`);
    setPasteText("");
  };

  const loadExample = () => {
    setRows(EXAMPLE_SHORTS.map(([title, views, label]) => ({ id: nextId++, title, views, label })));
    setIsExample(true);
    setPasteMsg("");
  };

  const reset = () => { setRows(blankRows(5)); setIsExample(false); setPasteMsg(""); };

  const downloadCsv = () => {
    const blob = new Blob([toCsv(rows, a.median)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url; link.download = "shorts-checker-results.csv"; link.click();
    URL.revokeObjectURL(url);
  };

  const chartData = [
    { name: "Useful (Yes)", value: a.yesMedian ?? 0, color: "#10b981" },
    { name: "About you (No)", value: a.noMedian ?? 0, color: "#ef4444" },
  ];
  const toneClass = a.verdict.tone === "good" ? "bg-emerald-50 border-emerald-200 text-emerald-900" : a.verdict.tone === "bad" ? "bg-amber-50 border-amber-200 text-amber-900" : "bg-[#f8f9fb] border-[#e4e8f0] text-[#0f1523]";

  return (
    <div className="min-h-screen bg-[#f8f9fb] pt-24 pb-20">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
        <button onClick={onBack} className="mb-7 inline-flex items-center gap-2 text-sm text-[#6b7a99] hover:text-[#0f1523] cursor-pointer">
          <ArrowLeft size={16} /> Back to tools
        </button>

        {/* HERO */}
        <header className="grid lg:grid-cols-[1.05fr_0.95fr] gap-8 items-center mb-10">
          <div>
          <div className="inline-flex items-center gap-2 rounded-full bg-rose-50 border border-rose-100 px-3 py-1.5 text-xs font-semibold text-rose-700 mb-4">
            <Sparkles size={14} /> FREE CREATOR TOOL · NO SIGN-UP
          </div>
          <h1 className="text-4xl sm:text-5xl font-bold tracking-tight text-[#0f1523] mb-4" style={HEADING}>
            YouTube Shorts Checker: find out why your Shorts are stuck under 1,000 views
          </h1>
          <p className="text-lg text-[#6b7a99] leading-relaxed">
            Paste your Shorts and their views. In about 10 minutes you'll see your channel's real "normal", which kind of Short your audience
            actually rewards, and what to stop making. Free, and based on real data, not guesswork.
          </p>
          <div className="mt-4 flex flex-wrap gap-4 text-xs text-[#6b7a99]">
            <span className="inline-flex items-center gap-1.5"><ShieldCheck size={14} /> Your data stays in your browser</span>
            <span className="inline-flex items-center gap-1.5"><CheckCircle2 size={14} /> Free · No account · No channel login</span>
            <a href={VIDEO_URL} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 hover:text-[#0f1523]"><Youtube size={14} /> Watch the video</a>
          </div>
          </div>
          <figure className="relative">
            <img src="/images/shorts-checker/shorts-stuck-9-vs-3868.webp" width={1280} height={720} fetchPriority="high"
              alt="Same channel, same day: one YouTube Short got 9 views, the other 3,868 views. Why?"
              className="w-full rounded-3xl border border-[#e4e8f0] shadow-md" />
            <figcaption className="sr-only">Two Shorts from the same channel on the same day: 9 views vs 3,868 views.</figcaption>
          </figure>
        </header>

        {/* PAIN POINTS + VALUE */}
        <section aria-labelledby="pain" className="grid md:grid-cols-2 gap-5 mb-7">
          <div className="bg-white rounded-3xl border border-[#e4e8f0] p-6 sm:p-7 shadow-sm">
            <h2 id="pain" className="text-xl font-bold text-[#0f1523] mb-4" style={HEADING}>Sound familiar?</h2>
            <ul className="space-y-3 text-[#334155] text-sm leading-relaxed">
              {[
                "Your Shorts get a few views, then stop. Most never reach 1,000.",
                "One Short takes off, and the next ten flop. You don't know why.",
                "Everyone says something different: post at 6 pm, keep it under 15 seconds, use hashtags, post every day.",
                "You're posting a lot, but you don't know what to make next.",
              ].map((t) => (
                <li key={t} className="flex gap-3"><XCircle size={18} className="text-rose-500 shrink-0 mt-0.5" />{t}</li>
              ))}
            </ul>
          </div>
          <div className="bg-white rounded-3xl border border-[#e4e8f0] p-6 sm:p-7 shadow-sm">
            <h2 className="text-xl font-bold text-[#0f1523] mb-4" style={HEADING}>What this checker tells you</h2>
            <ul className="space-y-3 text-[#334155] text-sm leading-relaxed">
              {[
                "Your channel's normal: the median views of your Shorts, so you can tell a real hit from a flop.",
                "Whether your useful Shorts beat your personal or promo Shorts, and by how much.",
                "What share of your views comes from each kind of Short.",
                "A simple rule for what to stop and what to make three more of.",
              ].map((t) => (
                <li key={t} className="flex gap-3"><CheckCircle2 size={18} className="text-emerald-500 shrink-0 mt-0.5" />{t}</li>
              ))}
            </ul>
          </div>
        </section>

        {/* HOW IT WORKS */}
        <section aria-labelledby="how" className="rounded-3xl border border-rose-100 bg-gradient-to-br from-rose-50 via-white to-indigo-50 p-5 sm:p-7 mb-7">
          <h2 id="how" className="text-xl font-bold text-[#0f1523] mb-4" style={HEADING}>How to check your Shorts in 4 steps</h2>
          <ol className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              ["Open YouTube Studio", "Go to Content, then the Shorts tab."],
              ["Copy your Shorts", "Your last 20 to 30 Shorts with their views. Skip any less than a week old."],
              ["Label each one", "Yes if it gave the viewer one specific, useful thing. No if it was about you or asked for something."],
              ["Read your result", "Compare the two medians and follow the rule."],
            ].map(([title, text], i) => (
              <li key={title} className="bg-white rounded-2xl border border-[#e4e8f0] p-4">
                <div className="w-7 h-7 rounded-full bg-[#e11d48] text-white text-sm font-bold flex items-center justify-center mb-2">{i + 1}</div>
                <div className="font-semibold text-[#0f1523] text-sm mb-1">{title}</div>
                <div className="text-[#6b7a99] text-xs leading-relaxed">{text}</div>
              </li>
            ))}
          </ol>
        </section>

        {/* TOOL */}
        <div className="grid lg:grid-cols-[1.15fr_0.85fr] gap-6 items-start mb-16">
          {/* INPUT */}
          <section aria-labelledby="your-shorts" className="bg-white rounded-3xl border border-[#e4e8f0] p-5 sm:p-7 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <h2 id="your-shorts" className="text-xl font-bold text-[#0f1523]" style={HEADING}>Your Shorts</h2>
              <div className="flex gap-2">
                <button onClick={loadExample} className="px-3 py-1.5 rounded-xl text-xs font-medium border border-[#e4e8f0] text-[#334155] hover:border-rose-200 cursor-pointer">Try my example</button>
                <button onClick={reset} className="px-3 py-1.5 rounded-xl text-xs font-medium border border-[#e4e8f0] text-[#6b7a99] hover:text-[#0f1523] cursor-pointer inline-flex items-center gap-1"><RotateCcw size={12} /> Clear</button>
              </div>
            </div>

            {isExample && (
              <p className="mb-4 text-xs rounded-xl bg-indigo-50 border border-indigo-100 text-indigo-800 px-3 py-2">
                Showing TheRichLifePlan's own 83 Shorts. Blank labels are lists, advice or off-topic Shorts. Press Clear to check yours.
              </p>
            )}

            <div className="inline-flex rounded-xl bg-[#f1f3f8] p-1 mb-4">
              {(["paste", "type"] as const).map((m) => (
                <button key={m} onClick={() => setMode(m)}
                  className={`px-4 py-1.5 rounded-lg text-sm font-medium cursor-pointer ${mode === m ? "bg-white text-[#0f1523] shadow-sm" : "text-[#6b7a99]"}`}>
                  {m === "paste" ? "Paste a list" : "Type them in"}
                </button>
              ))}
            </div>

            {mode === "paste" && (
              <div className="mb-5">
                <label htmlFor="paste" className="block text-sm text-[#334155] mb-2">One Short per line: title, then views (3868, 3.8K or "3.8K views" all work).</label>
                <textarea id="paste" value={pasteText} onChange={(e) => { setPasteText(e.target.value); setPasteMsg(""); }} rows={6}
                  placeholder={"How to sell eBooks with Claude, 3.8K views\nSmall creators, let's grow together, 9 views"}
                  className="w-full rounded-2xl border border-[#e4e8f0] bg-[#f8f9fb] p-3 text-sm text-[#0f1523] focus:outline-none focus:ring-2 focus:ring-rose-200" />
                <div className="flex flex-wrap items-center gap-3 mt-2">
                  <button onClick={addParsed} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#e11d48] text-white text-sm font-medium hover:bg-[#be123c] cursor-pointer">
                    <ClipboardPaste size={15} /> Add to my list
                  </button>
                  {pasteMsg && <span className="text-xs text-[#6b7a99]" role="status">{pasteMsg}</span>}
                </div>
              </div>
            )}

            <div className="border border-[#e4e8f0] rounded-2xl overflow-hidden">
              <div className="hidden sm:grid grid-cols-[1fr_86px_118px_28px] gap-2 px-3 py-2 bg-[#f8f9fb] text-[11px] font-semibold uppercase tracking-wide text-[#6b7a99]">
                <span>Short title</span><span>Views</span><span>Useful?</span><span />
              </div>
              <div className="max-h-[460px] overflow-y-auto divide-y divide-[#eef0f5]">
                {rows.map((r) => {
                  const vs = r.views === null || a.median === null ? null : r.views > a.median ? "up" : r.views < a.median ? "down" : null;
                  return (
                    <div key={r.id} className="grid grid-cols-[1fr_118px_28px] sm:grid-cols-[1fr_86px_118px_28px] gap-2 px-3 py-2.5 sm:py-2 items-center">
                      <input aria-label="Short title" value={r.title} onChange={(e) => update(r.id, { title: e.target.value })} placeholder="Short title"
                        className="col-span-3 sm:col-span-1 min-w-0 text-sm text-[#0f1523] bg-transparent focus:outline-none" />
                      <div className="flex items-center gap-1">
                        <input aria-label="Views" inputMode="numeric" value={r.views ?? ""} placeholder="0"
                          onChange={(e) => { const v = e.target.value.replace(/[^\d]/g, ""); update(r.id, { views: v === "" ? null : Number(v) }); }}
                          className="w-full text-sm text-right text-[#0f1523] bg-[#f8f9fb] rounded-lg px-2 py-1 focus:outline-none focus:ring-2 focus:ring-rose-200" />
                        {vs === "up" && <TrendingUp size={13} className="text-emerald-500 shrink-0" aria-label="Above your median" />}
                        {vs === "down" && <TrendingDown size={13} className="text-rose-400 shrink-0" aria-label="Below your median" />}
                      </div>
                      <div className="flex gap-1" role="group" aria-label="Gave one useful thing?">
                        {(["yes", "no"] as const).map((l) => (
                          <button key={l} onClick={() => update(r.id, { label: r.label === l ? null : l })} aria-pressed={r.label === l}
                            className={`flex-1 py-1 rounded-lg text-xs font-semibold cursor-pointer border ${r.label === l ? (l === "yes" ? "bg-emerald-500 border-emerald-500 text-white" : "bg-rose-500 border-rose-500 text-white") : "border-[#e4e8f0] text-[#6b7a99] hover:border-[#cbd2e0]"}`}>
                            {l === "yes" ? "Yes" : "No"}
                          </button>
                        ))}
                      </div>
                      <button onClick={() => setRows((rs) => rs.filter((x) => x.id !== r.id))} aria-label="Remove this Short" className="text-[#b0b8c9] hover:text-rose-500 cursor-pointer"><Trash2 size={14} /></button>
                    </div>
                  );
                })}
              </div>
            </div>
            <button onClick={() => setRows((rs) => [...rs, ...blankRows(1)])} className="mt-3 inline-flex items-center gap-1.5 text-sm text-[#4f46e5] font-medium cursor-pointer">
              <Plus size={15} /> Add a Short
            </button>
          </section>

          {/* RESULTS */}
          <section aria-labelledby="results" aria-live="polite" className="bg-white rounded-3xl border border-[#e4e8f0] p-5 sm:p-7 shadow-sm lg:sticky lg:top-24">
            <h2 id="results" className="text-xl font-bold text-[#0f1523] mb-4" style={HEADING}>Your results</h2>
            <div className="grid grid-cols-2 gap-3 mb-4">
              {[
                ["Your normal (median views)", fmt(a.median), "text-[#0f1523]"],
                ["Gap: useful vs. about you", a.gap === null ? "—" : `${a.gap.toFixed(1)}x`, "text-[#4f46e5]"],
                [`Useful median (${a.yesCount})`, fmt(a.yesMedian), "text-emerald-600"],
                [`About-you median (${a.noCount})`, fmt(a.noMedian), "text-rose-600"],
              ].map(([label, value, color]) => (
                <div key={label} className="rounded-2xl bg-[#f8f9fb] p-3">
                  <div className="text-[11px] text-[#6b7a99] mb-1">{label}</div>
                  <div className={`text-2xl font-bold ${color}`}>{value}</div>
                </div>
              ))}
            </div>

            <div className="mb-4">
              <div className="flex justify-between text-xs text-[#6b7a99] mb-1.5">
                <span>Share of your views from useful Shorts</span><span className="font-semibold text-[#0f1523]">{a.yesShare === null ? "—" : `${Math.round(a.yesShare * 100)}%`}</span>
              </div>
              <div className="h-2.5 rounded-full bg-[#eef0f5] overflow-hidden"><div className="h-full bg-emerald-500 rounded-full transition-all" style={{ width: `${(a.yesShare ?? 0) * 100}%` }} /></div>
            </div>

            {a.yesMedian !== null && a.noMedian !== null && (
              <div className="h-40 mb-4" aria-label="Median views: useful vs about you">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} margin={{ top: 18, right: 8, left: 8, bottom: 0 }}>
                    <XAxis dataKey="name" tick={{ fontSize: 11, fill: "#6b7a99" }} axisLine={false} tickLine={false} />
                    <YAxis hide />
                    <Bar dataKey="value" radius={[10, 10, 0, 0]} isAnimationActive={false}>
                      {chartData.map((d) => <Cell key={d.name} fill={d.color} />)}
                      <LabelList dataKey="value" position="top" formatter={(v: number) => fmt(v)} style={{ fontSize: 12, fontWeight: 700, fill: "#0f1523" }} />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}

            <div className={`rounded-2xl border p-4 mb-4 ${toneClass}`}>
              <div className="font-semibold text-sm mb-1">{a.verdict.title}</div>
              <p className="text-xs leading-relaxed opacity-90">{a.verdict.text}</p>
            </div>

            {a.count > 0 && (
              <p className="text-xs text-[#6b7a99] mb-4">
                {a.count} Shorts checked · {a.over1k} crossed 1,000 views{a.over1k > 0 ? ` (${a.over1kYes} of them useful)` : ""}.
              </p>
            )}

            <div className="rounded-2xl bg-[#0f1523] text-white p-4 mb-4">
              <div className="text-[11px] uppercase tracking-widest text-white/60 mb-2">Your rule from now on</div>
              <p className="text-sm leading-relaxed">
                A type of Short lands <b>below {fmt(a.median)}</b> views three times in a row: stop making it.
                It lands <b>above</b>: make three more like it, straight away.
              </p>
            </div>

            <button onClick={downloadCsv} disabled={a.count === 0}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-[#e4e8f0] text-sm font-medium text-[#0f1523] hover:border-rose-200 disabled:opacity-50 cursor-pointer">
              <Download size={15} /> Download my results (CSV)
            </button>
          </section>
        </div>

        {/* VIDEO */}
        <section aria-labelledby="watch" className="mb-16">
          <h2 id="watch" className="text-2xl sm:text-3xl font-bold text-[#0f1523] mb-2" style={HEADING}>Watch the full breakdown</h2>
          <p className="text-[#6b7a99] mb-5 max-w-3xl">How I analysed all 85 of my Shorts, the one thing that explained almost everything, and every popular tip tested on real data.</p>
          <div className="grid lg:grid-cols-[1.6fr_1fr] gap-6 items-start">
            <VideoEmbed title="Why Your Shorts Get Stuck Under 1K Views (I Analysed All 85 of Mine)" />
            <SameDayShorts />
          </div>
        </section>

        {/* EXPLAINER (SEO content) */}
        <article className="max-w-3xl mx-auto mb-16 text-[#334155] leading-relaxed">
          <h2 className="text-2xl sm:text-3xl font-bold text-[#0f1523] mb-4" style={HEADING}>Why do YouTube Shorts get stuck at low views?</h2>
          <p className="mb-4">
            In simple terms, YouTube shows a new Short to a small group of viewers first. If they swipe away, it mostly stops there. If they keep
            watching, it gets shown to more people, then more. YouTube Studio even shows this for each Short as <b>viewed vs. swiped away</b>.
          </p>
          <StuckFunnel />
          <p className="mb-8">
            So the question that matters isn't the perfect posting time or length. It's whether a stranger gets something in the first
            seconds. A Short that asks people to care before it gives them anything (a sale, an update about you, "please support my channel")
            gets swiped, and never leaves that first small group.
          </p>

          <h2 className="text-2xl sm:text-3xl font-bold text-[#0f1523] mb-4" style={HEADING}>What I found in my own 83 Shorts</h2>
          <div className="grid sm:grid-cols-3 gap-3 mb-4 not-prose">
            {[
              [<BarChart3 key="a" size={18} />, "9 out of 10", "of my Shorts never crossed 1,000 views."],
              [<Lightbulb key="b" size={18} />, "144 vs 17", "median views: useful Shorts vs Shorts about me."],
              [<Users key="c" size={18} />, "8 of 8", "Shorts over 1,000 views gave the viewer one useful thing."],
            ].map(([icon, big, small], i) => (
              <div key={i} className="bg-white rounded-2xl border border-[#e4e8f0] p-4">
                <div className="text-[#e11d48] mb-2">{icon}</div>
                <div className="text-xl font-bold text-[#0f1523]">{big}</div>
                <div className="text-xs text-[#6b7a99]">{small}</div>
              </div>
            ))}
          </div>
          <div className="grid sm:grid-cols-2 gap-4 mb-5">
            <MedianBars />
            <WaffleGrid />
          </div>
          <p className="mb-8">
            Useful Shorts brought in 93% of all my Shorts views. Posting every day didn't help: nine daily challenge updates had a median of 20 views,
            and none beat my normal of 35. Hashtags were on my best and worst Shorts alike. Press <b>Try my example</b> above to explore the full list,
            then run the same check on your channel.
          </p>

          <h2 className="text-2xl sm:text-3xl font-bold text-[#0f1523] mb-4" style={HEADING}>Frequently asked questions</h2>
          <div className="space-y-3">
            {SHORTS_FAQ.map((f) => (
              <details key={f.q} className="group bg-white rounded-2xl border border-[#e4e8f0] p-4">
                <summary className="flex items-center justify-between gap-3 cursor-pointer list-none font-semibold text-[#0f1523]">
                  <h3 className="text-base">{f.q}</h3>
                  <ChevronDown size={16} className="shrink-0 transition-transform group-open:rotate-180 text-[#6b7a99]" />
                </summary>
                <p className="mt-3 text-sm">{f.a}</p>
              </details>
            ))}
          </div>
        </article>

        {/* CTA */}
        <section className="max-w-3xl mx-auto rounded-3xl bg-[#0f1523] text-white p-7 sm:p-9 text-center">
          <h2 className="text-2xl font-bold mb-2" style={HEADING}>Want the full breakdown?</h2>
          <p className="text-white/70 text-sm mb-5">Watch how I analysed all my Shorts, and what I'm changing because of it.</p>
          <div className="flex flex-wrap justify-center gap-3">
            <a href={VIDEO_URL} target="_blank" rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#e11d48] text-white text-sm font-medium hover:bg-[#be123c]">
              <Youtube size={16} /> Watch the video
            </a>
            <a href={CHANNEL_URL} target="_blank" rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl border border-white/20 text-white text-sm font-medium hover:bg-white/10">
              Subscribe to TheRichLifePlan
            </a>
          </div>
        </section>
      </div>
    </div>
  );
}
