import { ArrowLeft, BookOpen, Globe2, Heart, ShoppingCart, Sparkles, Waves } from "lucide-react";
import { useSEO } from "../../hooks/useSEO";

const amazonUrl = "https://www.amazon.com/dp/B0HTF4NYGF";
const coverImage = "https://images-na.ssl-images-amazon.com/images/P/B0HTF4NYGF.01._SCLZZZZZZZ_.jpg";
const title = "Mira and the Moonlit Mermaid";
const description = "Discover Mira and the Moonlit Mermaid by Summit Kumar Tiwari, a gentle ocean adventure storybook about friendship, courage, kindness and caring for the sea.";

const faq = [
  { question: "What is Mira and the Moonlit Mermaid about?", answer: "It is a gentle ocean adventure about friendship, courage, kindness and caring for the sea." },
  { question: "Who is the author?", answer: "The Amazon listing identifies Summit Kumar Tiwari as the author." },
  { question: "Where can I buy the book?", answer: "The book is listed on Amazon. Visit the product page to check the current price, available formats and delivery options for your location." },
  { question: "Can I order it outside the United States?", answer: "Amazon marketplace availability, shipping and import charges vary by country. Use the Amazon store links on this page to check availability in your region." },
];

const stores = [
  ["United States", "https://www.amazon.com/dp/B0HTF4NYGF"],
  ["United Kingdom", "https://www.amazon.co.uk/dp/B0HTF4NYGF"],
  ["Canada", "https://www.amazon.ca/dp/B0HTF4NYGF"],
  ["India", "https://www.amazon.in/dp/B0HTF4NYGF"],
  ["Germany", "https://www.amazon.de/dp/B0HTF4NYGF"],
  ["Australia", "https://www.amazon.com.au/dp/B0HTF4NYGF"],
];

export function KidsActivityBookPage({ onBack }: { onBack: () => void }) {
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "Book", "name": title, "author": { "@type": "Person", "name": "Summit Kumar Tiwari" }, "description": description, "inLanguage": "en", "url": "https://richlifetools.com/products/mira-and-the-moonlit-mermaid", "sameAs": amazonUrl, "publisher": { "@type": "Organization", "name": "TheRichLifePlan" } },
      { "@type": "FAQPage", "mainEntity": faq.map(({ question, answer }) => ({ "@type": "Question", "name": question, "acceptedAnswer": { "@type": "Answer", "text": answer } })) }
    ]
  };
  useSEO({ title: "Mira and the Moonlit Mermaid | Children's Ocean Adventure Book", description, url: "/products/mira-and-the-moonlit-mermaid", jsonLd });

  return (
    <div className="min-h-screen bg-[#f2fbff] pt-16 text-[#142b43]">
      <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
        <button onClick={onBack} className="mb-7 inline-flex items-center gap-2 text-sm font-semibold text-slate-500 hover:text-slate-900"><ArrowLeft size={16} /> Back to products</button>
        <section className="overflow-hidden rounded-[2rem] bg-white shadow-sm ring-1 ring-cyan-100">
          <div className="grid lg:grid-cols-[0.85fr_1.15fr]">
            <div className="flex items-center justify-center bg-gradient-to-br from-[#d7f5ff] via-[#b4e8f5] to-[#e7ddff] p-7 sm:p-10">
              <img src={coverImage} alt="Mira and the Moonlit Mermaid book cover by Summit Kumar Tiwari, showing a mermaid with a seahorse and sea turtle beneath a moonlit ocean" className="block max-h-[680px] w-full max-w-[440px] rounded-xl object-contain shadow-2xl" />
            </div>
            <div className="flex flex-col justify-center p-7 sm:p-10 lg:p-12">
              <div className="mb-4 inline-flex w-fit items-center gap-2 rounded-full bg-cyan-50 px-4 py-2 text-xs font-bold uppercase tracking-wider text-cyan-800"><Sparkles size={14}/> Now on Amazon</div>
              <h1 className="text-4xl font-black leading-tight tracking-tight sm:text-5xl" style={{fontFamily:"'Bricolage Grotesque', sans-serif"}}>{title}</h1>
              <p className="mt-4 text-xl font-semibold text-cyan-800">A Gentle Ocean Adventure</p>
              <p className="mt-2 text-sm font-medium text-slate-500">By Summit Kumar Tiwari</p>
              <p className="mt-6 text-base leading-7 text-slate-600">Dive into a gentle ocean adventure with Mira, a moonlit mermaid, and her underwater friends. A story celebrating friendship, courage, kindness and caring for the sea.</p>
              <div className="mt-7 grid gap-3 sm:grid-cols-2">
                <div className="flex items-start gap-3 rounded-2xl bg-[#f0fbff] p-4"><Heart size={20} className="mt-0.5 shrink-0 text-rose-500"/><span className="text-sm font-semibold">A story about friendship and kindness</span></div>
                <div className="flex items-start gap-3 rounded-2xl bg-[#f0fbff] p-4"><Waves size={20} className="mt-0.5 shrink-0 text-cyan-700"/><span className="text-sm font-semibold">A magical moonlit underwater world</span></div>
                <div className="flex items-start gap-3 rounded-2xl bg-[#f0fbff] p-4"><Sparkles size={20} className="mt-0.5 shrink-0 text-violet-500"/><span className="text-sm font-semibold">Courage and caring for the sea</span></div>
                <div className="flex items-start gap-3 rounded-2xl bg-[#f0fbff] p-4"><BookOpen size={20} className="mt-0.5 shrink-0 text-emerald-600"/><span className="text-sm font-semibold">An illustrated ocean adventure</span></div>
              </div>
              <a href={amazonUrl} target="_blank" rel="noopener noreferrer" className="mt-9 inline-flex min-h-14 items-center justify-center gap-3 rounded-2xl bg-[#ff9900] px-7 py-4 text-base font-extrabold text-[#17202a] shadow-lg shadow-orange-200 transition hover:bg-[#f3a847]">Get Now on Amazon <ShoppingCart size={19}/></a>
              <p className="mt-4 text-xs leading-5 text-slate-500">Amazon displays the latest price, formats, shipping and import charges for your delivery address.</p>
            </div>
          </div>
        </section>
        <section className="mt-12 grid gap-8 lg:grid-cols-[1.1fr_0.9fr]">
          <div className="rounded-3xl bg-white p-7 shadow-sm ring-1 ring-cyan-100 sm:p-9">
            <h2 className="text-2xl font-extrabold">A gentle journey beneath the waves</h2>
            <p className="mt-4 leading-7 text-slate-600">Looking for a mermaid storybook, a children's ocean adventure book, or an illustrated story about friendship and kindness? Meet Mira in a beautiful underwater world filled with wonder. The story's themes encourage young readers to value courage, care for others and protect the sea.</p>
            <h3 className="mt-7 text-lg font-bold">At the heart of the story</h3>
            <ul className="mt-3 grid gap-3 sm:grid-cols-2">
              {["Friendship and caring for others","Finding courage through adventure","Choosing kindness","Respecting and caring for the ocean","A mermaid and her sea friends","A colourful moonlit underwater setting"].map(item => <li key={item} className="rounded-xl bg-[#f0fbff] px-4 py-3 text-sm font-medium text-slate-700">{item}</li>)}
            </ul>
          </div>
          <aside className="rounded-3xl bg-[#103b59] p-7 text-white shadow-sm sm:p-9">
            <h2 className="text-2xl font-extrabold">Find your Amazon store</h2>
            <p className="mt-4 leading-7 text-slate-200">Choose a marketplace to check whether this edition is available for your region. Amazon confirms local availability, price and delivery at checkout.</p>
            <div className="mt-6 grid grid-cols-2 gap-2">
              {stores.map(([label, url]) => <a key={label} href={url} target="_blank" rel="noopener noreferrer" className="rounded-xl border border-white/20 px-3 py-3 text-center text-sm font-semibold hover:bg-white/10">{label}</a>)}
            </div>
            <a href={amazonUrl} target="_blank" rel="noopener noreferrer" className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#ff9900] px-5 py-4 font-extrabold text-[#17202a] hover:bg-[#f3a847]">Get Now <ShoppingCart size={18}/></a>
          </aside>
        </section>
        <section className="mt-12 rounded-3xl bg-white p-7 shadow-sm ring-1 ring-cyan-100 sm:p-9">
          <h2 className="text-2xl font-extrabold">Frequently asked questions</h2>
          <div className="mt-6 divide-y divide-slate-100">{faq.map(({question, answer}) => <div key={question} className="py-5 first:pt-0 last:pb-0"><h3 className="font-bold">{question}</h3><p className="mt-2 text-sm leading-6 text-slate-600">{answer}</p></div>)}</div>
        </section>
      </main>
    </div>
  );
}
