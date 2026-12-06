import { ArrowRight } from "lucide-react";
import type { Product } from "../types";
import { ProductBadge } from "./ProductBadge";
import option2CarUrl from "../assets/option2-car-hero.webp?url";
import moneyFlowPreviewUrl from "../assets/moneyflow-dashboard-preview.svg?url";
import { detectVisitorCurrency } from "../../../utils/visitorCurrency";

const typeLabels: Record<Product["type"], string> = {
  ebook: "Ebook",
  template: "Template",
  printable: "Printable",
  tool: "Digital Tool",
  book: "Amazon Book",
};

export function ProductCard({ product, onOpen }: { product: Product; onOpen: (product: Product) => void }) {
  const visitorCurrency = detectVisitorCurrency();
  const localizedPlaybookPrice = product.slug === "mira-and-the-moonlit-mermaid" ? "Available on Amazon" : product.slug === "digital-product-playbook" && visitorCurrency === "USD"
    ? "$9.99"
    : `₹${product.price.toLocaleString("en-IN")}`;
  return (
    <article className="group overflow-hidden rounded-3xl border border-[#e4e8f0] bg-white shadow-sm transition-all duration-300 hover:-translate-y-1 hover:border-indigo-200 hover:shadow-xl hover:shadow-indigo-50">
      <button onClick={() => onOpen(product)} className="block w-full text-left cursor-pointer" aria-label={`View ${product.name}`}>
        <div className={product.slug === "moneyflow-budget-planner" ? "relative overflow-hidden bg-[#073b36] p-0" : "relative aspect-[4/3] overflow-hidden bg-[#f3f5f9] p-5"}>
          {product.slug === "mira-and-the-moonlit-mermaid" ? (\n            <img src="https://images-na.ssl-images-amazon.com/images/P/B0HTF4NYGF.01._SCLZZZZZZZ_.jpg" alt="Mira and the Moonlit Mermaid by Summit Kumar Tiwari book cover" loading="lazy" className="block h-full w-full object-contain p-2 transition-transform duration-500 group-hover:scale-[1.02]" />\n          ) : product.slug === "digital-product-playbook" ? (
            <img src="/images/digital-product-playbook-cover.webp" alt="35+ Digital Product Ideas playbook cover" loading="lazy" className="block h-full w-full object-contain p-3 transition-transform duration-500 group-hover:scale-[1.02]" />
          ) : product.slug === "smart-parking-sticker" ? (
            <div className="relative h-full w-full overflow-hidden rounded-2xl bg-[#03151c] shadow-lg transition-transform duration-500 group-hover:scale-[1.02]">
              <img
                src={option2CarUrl}
                alt="Smart Parking Sticker on a parked car"
                className="h-full w-full object-cover object-[78%_58%] transition-transform duration-500 group-hover:scale-[1.03]"
              />
            </div>
          ) : product.slug === "moneyflow-budget-planner" ? (
            <img src={moneyFlowPreviewUrl} alt="MoneyFlow budget planner dashboard preview" loading="lazy" className="block h-auto w-full object-contain transition-transform duration-500 group-hover:scale-[1.01]" />
          ) : (
            <div
              className="relative flex h-full w-full items-center justify-center overflow-hidden rounded-2xl px-8 text-center shadow-lg transition-transform duration-500 group-hover:scale-[1.02]"
              style={{ background: `linear-gradient(145deg, ${product.coverAccent}, #0f1523)` }}
            >
              <div className="absolute -right-10 -top-10 h-32 w-32 rounded-full bg-white/10" />
              <div className="absolute -bottom-12 -left-8 h-36 w-36 rounded-full bg-white/10" />
              <div className="relative whitespace-pre-line text-2xl font-bold leading-tight tracking-tight text-white sm:text-3xl" style={{ fontFamily: "'Bricolage Grotesque', sans-serif" }}>
                {product.coverLabel}
              </div>
            </div>
          )}
          {product.badge && (
            <div className={product.slug === "moneyflow-budget-planner" ? "absolute right-4 top-4 z-10" : "absolute left-8 top-8"}>
              <ProductBadge badge={product.badge} />
            </div>
          )}
        </div>
        <div className="p-6">
          <div className="mb-3 flex items-center gap-2 text-xs">
            <span className="font-mono uppercase tracking-wider text-[#4f46e5]">{product.category}</span>
            <span className="text-[#c4cad9]">·</span>
            <span className="text-[#6b7a99]">{typeLabels[product.type]}</span>
          </div>
          <h3 className="mb-2 text-xl font-bold text-[#0f1523] transition-colors group-hover:text-[#4f46e5]" style={{ fontFamily: "'Bricolage Grotesque', sans-serif" }}>
            {product.name}
          </h3>
          <p className="min-h-[48px] text-sm leading-relaxed text-[#6b7a99]">{product.shortDescription}</p>
          <div className="mt-6 flex items-center justify-between gap-4">
            <span className="inline-flex items-baseline gap-2 text-base font-semibold text-[#0f1523]">
              {product.isFree ? "FREE" : localizedPlaybookPrice}
              {product.originalPrice && <span className="text-xs font-medium text-[#8b95aa] line-through">₹{product.originalPrice.toLocaleString("en-IN")}</span>}
            </span>
            <span className="inline-flex items-center gap-2 rounded-full bg-[#4f46e5] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-all group-hover:bg-[#4338ca] group-hover:shadow-md">
              Buy now <ArrowRight size={15} className="transition-transform group-hover:translate-x-1" />
            </span>
          </div>
        </div>
      </button>
    </article>
  );
}
