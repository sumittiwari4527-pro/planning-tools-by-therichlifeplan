import { ArrowLeft, BookOpen, Check, Globe2, ShoppingCart, Sparkles } from "lucide-react";
import { useSEO } from "../../hooks/useSEO";

const amazonUrl = "https://www.amazon.com/dp/B0HTF4NYGF";
const faq = [
  { question: "What age is this activity book for?", answer: "My Fun Learning Activity Book is designed for children aged 3 and above." },
  { question: "What activities are included?", answer: "The workbook includes early-learning activities such as tracing, counting, colours, shapes, matching, mazes, patterns, letters and observation games." },
  { question: "Where can I buy the book?", answer: "The book is available through Amazon. Choose the Amazon marketplace and delivery options available for your location." },
  { question: "Is this a digital download?", answer: "This page links to the Amazon product listing. Check the available formats and delivery details on Amazon before ordering." },
];

export function KidsActivityBookPage({ onBack }: { onBack: () => void }) {
  const description = "Make early learning fun with My Fun Learning Activity Book, a colourful preschool workbook for kids ages 3+. Explore tracing, counting, colours, shapes, matching, mazes, patterns and first letters.";
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "Book", "name": "My Fun Learning Activity Book", "description": description, "inLanguage": "en", "audience": { "@type": "PeopleAudience", "suggestedMinAge": 3 }, "url": "https://richlifetools.com/products/my-fun-learning-activity-book", "sameAs": amazonUrl, "publisher": { "@type": "Organization", "name": "TheRichLifePlan" } },
      { "@type": "FAQPage", "mainEntity": faq.map(({ question, answer }) => ({ "@type": "Question", "name": question, "acceptedAnswer": { "@type": "Answer", "text": answer } })) }
    ]
  };
  useSEO({ title: "My Fun Learning Activity Book for Kids Ages 3+ | Preschool Workbook", description, url: "/products/my-fun-learning-activity-book", jsonLd });

  return (
    <div className="min-h-screen bg-[#fffaf2] pt-16 text-[#192338]">
      <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
        <button onClick={onBack} className="mb-7 inline-flex items-center gap-2 text-sm font-semibold text-slate-500 hover:text-slate-900"><ArrowLeft size={16} /> Back to products</button>
        <section className="overflow-hidden rounded-[2rem] bg-white shadow-sm ring-1 ring-orange-100">
          <div className="grid lg:grid-cols-[0.9fr_1.1fr]">
            <div className="flex min-h-[430px] items-center justify-center bg-gradient-to-br from-[#fef0cf] via-[#ffe3d5] to-[#e3f5ed] p-8 sm:p-12">
              <div className="relative w-full max-w-[310px] rotate-[-2deg] rounded-[1.35rem] border-[7px] border-white bg-gradient-to-br from-[#ffcf58] via-[#ff9d72] to-[#8ed9c0] px-5 py-8 text-center shadow-2xl">
                <div className="absolute -right-3 -top-3 rounded-full bg-[#4f46e5] px-3 py-2 text-xs font-extrabold text-white shadow-lg">AGES 3+</div>
                <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-white/80 text-[#4f46e5]"><BookOpen size={34} /></div>
                <div className="text-[2rem] font-black leading-[1.02] tracking-tight text-[#17324b]">MY FUN<br/>LEARNING<br/>ACTIVITY BOOK</div>
                <div className="mt-4 inline-block rounded-full bg-white/90 px-4 py-2 text-sm font-bold text-[#17324b]">Play, Learn & Explore!</div>
                <div className="mt-7 flex justify-center gap-3 text-3xl" aria-hidden="true"><span>🌈</span><span>🔢</span><span>🔤</span><span>⭐</span></div>
                <div className="mt-5 text-[10px] font-bold uppercase tracking-[0.2em] text-[#17324b]/70">A playful preschool workbook</div>
              </div>
            </div>
            <div className="flex flex-col justify-center p-7 sm:p-10 lg:p-12">
              <div className="mb-4 inline-flex w-fit items-center gap-2 rounded-full bg-emerald-50 px-4 py-2 text-xs font-bold uppercase tracking-wider text-emerald-700"><Sparkles size={14}/> Now published on Amazon</div>
              <h1 className="text-4xl font-black leading-tight tracking-tight sm:text-5xl" style={{fontFamily:"'Bricolage Grotesque', sans-serif"}}>My Fun Learning Activity Book</h1>
              <p className="mt-4 text-xl font-semibold text-[#4f46e5]">Play, Learn & Explore!</p>
              <p className="mt-5 text-base leading-7 text-slate-600">Make learning time more joyful with a preschool activity workbook created for curious little learners aged 3 and above. Children can practise early skills through simple, engaging activities at home or alongside an adult.</p>
              <div className="mt-7 grid gap-3 sm:grid-cols-2">
                {["Colours, shapes and early concepts","Counting and number practice","Tracing lines and first letters","Matching, patterns and observation","Mazes and connect-the-dots","Fun activities for ages 3+"].map(item => <div key={item} className="flex items-start gap-2 text-sm leading-6 text-slate-700"><Check size={17} className="mt-1 shrink-0 text-emerald-600"/>{item}</div>)}
              </div>
              <a href={amazonUrl} target="_blank" rel="noopener noreferrer" className="mt-9 inline-flex min-h-14 items-center justify-center gap-3 rounded-2xl bg-[#ff9900] px-7 py-4 text-base font-extrabold text-[#17202a] shadow-lg shadow-orange-200 transition hover:bg-[#f3a847]">Get Now on Amazon <ShoppingCart size={19}/></a>
              <div className="mt-4 flex items-center gap-2 text-xs leading-5 text-slate-500"><Globe2 size={15}/> Amazon marketplace, format, price and delivery availability depend on your country.</div>
            </div>
          </div>
        </section>
        <section className="mt-12 grid gap-8 lg:grid-cols-[1.1fr_0.9fr]">
          <div className="rounded-3xl bg-white p-7 shadow-sm ring-1 ring-orange-100 sm:p-9">
            <h2 className="text-2xl font-extrabold">A playful way to build preschool skills</h2>
            <p className="mt-4 leading-7 text-slate-600">Looking for a preschool activity book, toddler learning workbook or educational workbook for a 3-year-old? This activity book brings together screen-free exercises that encourage children to notice, match, count, trace and explore.</p>
            <h3 className="mt-7 text-lg font-bold">Learning activities include</h3>
            <ul className="mt-3 grid gap-2 sm:grid-cols-2">{["My Color World","Big or Small?","Count and Match","Trace the Lines","Shapes Around Us","Match the Animals","Finish the Picture","Count and Colour","Spot the Differences","Which One Is Different?","Maze Fun","Connect the Dots","Match the Shadows","What Comes Next?","Colour by Number","What Doesn’t Belong?","Find and Colour","My First Letters"].map(item => <li key={item} className="rounded-xl bg-[#fff8eb] px-4 py-3 text-sm font-medium text-slate-700">{item}</li>)}</ul>
          </div>
          <aside className="rounded-3xl bg-[#17243b] p-7 text-white shadow-sm sm:p-9">
            <h2 className="text-2xl font-extrabold">Find it on Amazon</h2>
            <p className="mt-4 leading-7 text-slate-300">Open the Amazon listing to review the current price, available formats, customer information and shipping options for your location.</p>
            <a href={amazonUrl} target="_blank" rel="noopener noreferrer" className="mt-7 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#ff9900] px-5 py-4 font-extrabold text-[#17202a] hover:bg-[#f3a847]">Get Now <ShoppingCart size={18}/></a>
            <p className="mt-4 text-xs leading-5 text-slate-400">Purchases are completed on Amazon. RichLifeTools does not process the book order.</p>
          </aside>
        </section>
        <section className="mt-12 rounded-3xl bg-white p-7 shadow-sm ring-1 ring-orange-100 sm:p-9">
          <h2 className="text-2xl font-extrabold">Frequently asked questions</h2>
          <div className="mt-6 divide-y divide-slate-100">{faq.map(({question, answer}) => <div key={question} className="py-5 first:pt-0 last:pb-0"><h3 className="font-bold">{question}</h3><p className="mt-2 text-sm leading-6 text-slate-600">{answer}</p></div>)}</div>
        </section>
      </main>
    </div>
  );
}
