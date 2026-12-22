import React, { useEffect, useState, useCallback } from "react";
import { Menu, X, Flame, Target, TrendingUp, Hash, ChevronRight, ArrowRight, ShoppingBag, FileSearch, Youtube, Instagram, User } from "lucide-react";
import { Link, useLocation, useNavigate as useRouterNavigate } from "react-router";

// ─── Constants & Types ───────────────────────────────────────────
import { SITE_NAME, CurrencyCode, CURRENCY_OPTIONS } from "./utils/constants";
import { useSEO } from "./hooks/useSEO";
import { articlePathById, pathForTool, toolIdByPath, ToolId, PRODUCTS_ROUTE, PARKING_ACTIVATION_ROUTE, PARKING_ORDER_SUCCESS_ROUTE, PARKING_STICKER_DOWNLOAD_ROUTE, productPath, productSlugFromPath } from "./utils/routes";

// ─── Features ────────────────────────────────────────────────────
import { FIRECalculator } from "./features/fire-calculator/FIRECalculator";
import { GoalPlanner } from "./features/goal-planner/GoalPlanner";
import { BMICalculator } from "./features/bmi-calculator/BMICalculator";
import { UnitConverter } from "./features/unit-converter/UnitConverter";
import { Blog } from "./features/blog/Blog";
import { ArticleView } from "./features/blog/ArticleView";
import { ProductsPage } from "./features/products/ProductsPage";
import { ProductDetailPage } from "./features/products/ProductDetailPage";
import { ParkingStickerBuilder } from "./features/parking/ParkingStickerBuilder";
import { ParkingOrderSuccessPage } from "./features/parking/ParkingOrderSuccessPage";
import { ParkingScanPage } from "./features/parking/ParkingScanPage";
import { ParkingStickerDownloadPage } from "./features/parking/ParkingStickerDownloadPage";
import { ParkingTagCheckout } from "./features/parking/ParkingTagCheckout";
import { tagsEnabled, tagDashboardUrl, accountUrl, looksSignedIn } from "./features/parking/tags";
import { MoneyFlowCheckout } from "./features/products/MoneyFlowCheckout";
import { getProductBySlug, products } from "./data/products/products";
import { ProductCard } from "./features/products/components/ProductCard";
import { ContactUsPage } from "./features/contact/ContactUsPage";
import { PrivacyPolicyPage } from "./features/legal/PrivacyPolicyPage";
import { TermsOfServicePage } from "./features/legal/TermsOfServicePage";
import { RefundPolicyPage } from "./features/legal/RefundPolicyPage";
import { ATSResumeChecker } from "./features/ats-resume-checker/ATSResumeChecker";
import { ShortsChecker } from "./features/shorts-checker/ShortsChecker";
import { shortsCheckerJsonLd } from "./features/shorts-checker/shortsFaq";
import { DigitalProductPlaybookPage } from "./features/products/DigitalProductPlaybookPage";
import { KidsActivityBookPage } from "./features/products/KidsActivityBookPage";

// ─── Data ───────────────────────────────────────────────────────
import { articles } from "./data/articles";

// ─── Types ──────────────────────────────────────────────────────
type Page = "home" | "tools" | "blog" | "article" | "products" | "product" | "parking" | "parking-activation" | "parking-success" | "parking-download" | "ats" | "shorts" | "contact" | "privacy" | "terms" | "refund";

// ─── Tool Definitions ───────────────────────────────────────────
const tools = [
  { id: "fire", icon: Flame, name: "FIRE Calculator", desc: "Precise financial independence calculator with visualizations", color: "#ef4444", bg: "#fee2e2" },
  { id: "goal", icon: Target, name: "Goal Planner", desc: "Multi-goal financial planning with actionable steps", color: "#8b5cf6", bg: "#f3f0ff" },
  { id: "bmi", icon: TrendingUp, name: "BMI Calculator", desc: "Body mass index with health context", color: "#10b981", bg: "#d1fae5" },
  { id: "unit", icon: Hash, name: "Unit Converter", desc: "Convert between length, weight, and temperature", color: "#f59e0b", bg: "#fef3c7" },
  { id: "ats", icon: FileSearch, name: "ATS Resume Checker", desc: "Check resume compatibility and find improvement areas", color: "#4f46e5", bg: "#eef0fd" },
  { id: "shorts", icon: Youtube, name: "YouTube Shorts Checker", desc: "Find out why your Shorts get stuck at low views", color: "#e11d48", bg: "#ffe4e6" },
] satisfies Array<{ id: ToolId; icon: typeof Flame; name: string; desc: string; color: string; bg: string }>;

const pageFromPath = (path: string): Page => {
  if (path === "/") return "home";
  if (path === "/tools/ats-resume-checker") return "ats";
  if (path === "/tools/youtube-shorts-checker") return "shorts";
  if (path === "/blog") return "blog";
  if (path === "/contact") return "contact";
  if (path === "/privacy") return "privacy";
  if (path === "/terms") return "terms";
  if (path === "/refund-policy") return "refund";
  if (path.startsWith("/blog/")) return "article";
  if (path === "/parking") return "parking";
  if (path === PARKING_ACTIVATION_ROUTE) return "parking-activation";
  if (path === PARKING_ORDER_SUCCESS_ROUTE) return "parking-success";
  if (path === PARKING_STICKER_DOWNLOAD_ROUTE) return "parking-download";
  if (path === PRODUCTS_ROUTE) return "products";
  if (path.startsWith(`${PRODUCTS_ROUTE}/`)) return "product";
  return "tools";
};

// ─── App Component ──────────────────────────────────────────────
export default function App() {
  const location = useLocation();
  const routerNavigate = useRouterNavigate();
  const path = location.pathname.replace(/\/+$/, "") || "/";

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
  }, [location.pathname, location.search]);
  const page = pageFromPath(path);
  const routeArticle = articles.find((article) => articlePathById.get(article.id) === path);
  const productSlug = productSlugFromPath(path);
  const routeProduct = productSlug ? getProductBySlug(productSlug) : undefined;
  const parkingBuilderMode = routeProduct?.slug === "smart-parking-sticker" && new URLSearchParams(location.search).get("mode") === "builder";
  const moneyFlowCheckoutMode = routeProduct?.slug === "moneyflow-budget-planner" && new URLSearchParams(location.search).get("checkout") === "1";
  const parkingEncryptedPayload = new URLSearchParams(location.search).get("data");
  const parkingActivationMode = page === "parking-activation";
  const [currency, setCurrency] = useState<CurrencyCode>("USD");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [selectedTool, setSelectedTool] = useState<string>(() => toolIdByPath.get(path) || "fire");

  // Customer accounts live on their own address. Hidden while the tag service is off.
  const accountLabel = looksSignedIn() ? "My account" : "Sign in";

  const navigate = (newPage: Page, tool?: ToolId) => {
    const route = newPage === "home" ? "/" : newPage === "tools" ? (tool ? pathForTool(tool) : "/tools") : newPage === "products" ? PRODUCTS_ROUTE : newPage === "contact" ? "/contact" : newPage === "privacy" ? "/privacy" : newPage === "terms" ? "/terms" : newPage === "refund" ? "/refund-policy" : "/blog";
    routerNavigate(route);
    setSelectedTool(tool || (newPage === "tools" ? selectedTool : "fire"));
    setMobileMenuOpen(false);
  };

  const openArticle = useCallback((id: number) => {
    const route = articlePathById.get(id);
    if (route) routerNavigate(route);
  }, [routerNavigate]);

  const activeTool = page === "tools" ? (toolIdByPath.get(path) || selectedTool) : selectedTool;
  const activeArticleId = page === "article" ? routeArticle?.id ?? null : null;

  // ─── SEO Setup ──────────────────────────────────────────────────
  const seConfig = {
    home: {
      title: SITE_NAME,
      description: "Free FIRE calculator, goal planning calculator, BMI calculator, and unit converter. Set financial goals and build an actionable savings plan — no sign-up required.",
      url: "/",
    },
    ats: {
      title: "Free ATS Resume Checker & Resume Score",
      description: "Check your resume for ATS-friendly structure, skills, job-description keywords, readability, and measurable achievements. Get a free resume score and downloadable PDF report.",
      url: "/tools/ats-resume-checker",
      jsonLd: {
        "@context": "https://schema.org",
        "@graph": [
          {
            "@type": "SoftwareApplication",
            name: "Free ATS Resume Checker",
            applicationCategory: "BusinessApplication",
            operatingSystem: "Any",
            url: "https://richlifetools.com/tools/ats-resume-checker",
            description: "A free browser-based resume checker that reviews resume structure, keyword coverage, readability, experience evidence, and job-description alignment, with a downloadable PDF report.",
            offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
            featureList: [
              "Resume structure and section checks",
              "Job-description keyword comparison",
              "Resume readability and experience feedback",
              "Downloadable PDF resume analysis report",
              "Browser-based resume processing"
            ]
          },
          {
            "@type": "FAQPage",
            mainEntity: [
              {
                "@type": "Question",
                name: "How does the free ATS resume checker work?",
                acceptedAnswer: {
                  "@type": "Answer",
                  text: "It uses rule-based checks to review resume structure, skills, keywords, readability, and evidence of achievements. Adding a job description enables a keyword comparison."
                }
              },
              {
                "@type": "Question",
                name: "Does this tool upload or store my resume?",
                acceptedAnswer: {
                  "@type": "Answer",
                  text: "Resume text is processed in your browser and is not sent to RichLifeTools. PDF reading loads the PDF.js library from a third-party CDN."
                }
              },
              {
                "@type": "Question",
                name: "Does the resume score guarantee that an ATS will accept my resume?",
                acceptedAnswer: {
                  "@type": "Answer",
                  text: "No. The score is an estimate from general rule-based checks and does not reproduce any specific applicant tracking system or guarantee an interview."
                }
              }
            ]
          }
        ]
      }
    },
    shorts: {
      title: "YouTube Shorts Checker: Why Are My Shorts Not Getting Views?",
      description: "Free YouTube Shorts checker. Find out why your Shorts get stuck under 1,000 views: see your median views, which Shorts your audience rewards, and what to stop making. No sign-up.",
      url: "/tools/youtube-shorts-checker",
      image: "https://richlifetools.com/images/shorts-checker/shorts-stuck-og.jpg",
      jsonLd: shortsCheckerJsonLd,
    },
    tools: {
      title: "Tools",
      description: "Precision calculators for financial planning, goal tracking, health metrics, and unit conversions.",
      url: path === "/tools" ? "/tools" : path,
    },
    blog: {
      title: "Articles",
      description: "In-depth pieces on mathematics, science, finance, and beyond.",
      url: "/blog",
    },
    products: {
      title: "Digital Products",
      description: "Practical digital guides, templates, printables, and tools for a richer life.",
      url: "/products",
    },
    parking: {
      title: "Smart Parking",
      description: "Smart Parking Sticker contact page.",
      url: "/parking",
    },
    "parking-activation": {
      title: "Get Your Smart Parking Sticker",
      description: "Submit your Smart Parking Sticker order details and personalized QR information.",
      url: PARKING_ACTIVATION_ROUTE,
    },
    "parking-download": {
      title: "Download Your Smart Parking Sticker",
      description: "Download your Smart Parking Sticker artwork.",
      url: PARKING_STICKER_DOWNLOAD_ROUTE,
    },
    "parking-success": {
      title: "Thank You for Your Smart Parking Sticker Order",
      description: "Your Smart Parking Sticker order is confirmed and ready to download.",
      url: PARKING_ORDER_SUCCESS_ROUTE,
    },
    privacy: {
      title: "Privacy Policy",
      description: "Privacy Policy for RichLifeTools, including how we handle contact, order, payment, and Smart Parking Sticker information.",
      url: "/privacy",
    },
    terms: {
      title: "Terms of Service",
      description: "Terms of Service governing use of RichLifeTools, its calculators, articles, digital products, and Smart Parking Sticker services.",
      url: "/terms",
    },
    refund: {
      title: "Refund & Cancellation Policy",
      description: "Refund and cancellation policy for RichLifeTools products and services, including Smart Parking Stickers and digital products.",
      url: "/refund-policy",
    },
    product: routeProduct
      ? {
          title: routeProduct.name,
          description: routeProduct.shortDescription,
          url: productPath(routeProduct.slug),
          image: routeProduct.slug === "digital-product-playbook" ? "https://richlifetools.com/images/digital-product-playbook-cover.webp" : routeProduct.slug === "mira-and-the-moonlit-mermaid" ? "https://images-na.ssl-images-amazon.com/images/P/B0HTF4NYGF.01._SCLZZZZZZZ_.jpg" : undefined,
        }
      : {
          title: "Product Not Found",
          description: "The requested digital product could not be found.",
          url: path,
        },
    article: routeArticle
      ? {
          title: routeArticle.title,
          description: routeArticle.excerpt,
          url: articlePathById.get(routeArticle.id),
          type: "article" as const,
        }
      : null,
  };

  const seoData = seConfig[page] || seConfig.tools;
  useSEO(seoData);

  const navLinks: [Page, string][] = [
    ["home", "Home"],
    ["tools", "Tools"],
    ["products", "Products"],
    ["blog", "Blog"],
    ["contact", "Contact"],
  ];

  return (
    <div className="min-h-screen bg-[#f8f9fb] text-[#0f1523] flex flex-col" style={{ fontFamily: "'Inter', sans-serif" }}>
      {/* ─── NAV ─────────────────────────────────────────────────── */}
      <nav className="fixed top-0 left-0 right-0 z-50 bg-white/90 backdrop-blur-md border-b border-[#e4e8f0]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between h-16">
            <button onClick={() => navigate("home")} className="flex items-center gap-2.5 cursor-pointer group">
              <div className="w-8 h-8 bg-[#4f46e5] rounded-xl flex items-center justify-center group-hover:scale-105 transition-transform shadow-md shadow-indigo-200">
                <span className="text-white font-mono font-bold text-xs">RL</span>
              </div>
              <span className="text-[#0f1523] font-bold tracking-tight" style={{ fontFamily: "'Bricolage Grotesque', sans-serif" }}>
                {SITE_NAME}
              </span>
            </button>
            <div className="hidden md:flex items-center gap-1">
              {navLinks.map(([p, label]) => (
                <button key={p} onClick={() => navigate(p)}
                  className={`px-4 py-2 rounded-xl text-sm font-medium transition-all cursor-pointer ${
                    page === p ? "bg-[#4f46e5] text-white shadow-md shadow-indigo-200" : "text-[#6b7a99] hover:text-[#0f1523] hover:bg-[#f1f3f8]"
                  }`}>{label}</button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              {tagsEnabled() && (
                <a href={accountUrl()}
                  className="inline-flex items-center gap-2 whitespace-nowrap min-h-10 px-3 sm:px-4 rounded-xl border border-[#d8deea] bg-white text-sm font-semibold text-[#0f1523] hover:border-indigo-300 hover:bg-[#eef0fd] transition-colors">
                  <User size={16} aria-hidden="true" className="hidden min-[380px]:block" /> {accountLabel}
                </a>
              )}
              <button className="md:hidden text-[#0f1523] w-10 h-10 flex items-center justify-center" aria-label={mobileMenuOpen ? "Close menu" : "Open menu"} aria-expanded={mobileMenuOpen} onClick={() => setMobileMenuOpen(!mobileMenuOpen)}>
                {mobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
              </button>
            </div>
          </div>
        </div>
        {mobileMenuOpen && (
          <div className="md:hidden bg-white border-t border-[#e4e8f0] px-4 py-3 space-y-1">
            {navLinks.map(([p, label]) => (
              <button key={p} onClick={() => navigate(p)}
                className={`block w-full text-left px-4 py-2.5 rounded-xl text-sm transition-all cursor-pointer ${
                  page === p ? "bg-[#4f46e5] text-white font-medium" : "text-[#6b7a99] hover:text-[#0f1523] hover:bg-[#f1f3f8]"
                }`}>{label}</button>
            ))}
          </div>
        )}
      </nav>

      <main className="flex-1">
        {/* HOME PAGE */}
        {page === "home" && (
          <div className="pt-16">
            <section className="relative min-h-[88vh] flex items-center overflow-hidden bg-[#f8f9fb]">
              <div className="absolute top-0 right-0 w-[600px] h-[600px] bg-indigo-100/60 rounded-full blur-3xl pointer-events-none -translate-y-1/4 translate-x-1/4" />
              <div className="absolute bottom-0 left-0 w-[400px] h-[400px] bg-cyan-100/40 rounded-full blur-3xl pointer-events-none" />
              <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-28 w-full">
                <div className="max-w-4xl">
                  <div className="inline-flex items-center gap-2 bg-[#eef0fd] border border-indigo-100 rounded-full px-4 py-1.5 mb-10">
                    <div className="w-1.5 h-1.5 bg-[#4f46e5] rounded-full animate-pulse" />
                    <span className="text-[#4f46e5] text-xs font-mono uppercase tracking-widest">Tools + Knowledge</span>
                  </div>
                  <h1 className="text-6xl sm:text-7xl lg:text-8xl font-bold text-[#0f1523] leading-[1.02] tracking-tight mb-6"
                    style={{ fontFamily: "'Bricolage Grotesque', sans-serif" }}>
                    Every tool.<br /><span className="text-[#4f46e5]">Every answer.</span>
                  </h1>
                  <p className="text-[#6b7a99] text-lg sm:text-xl leading-relaxed mb-12 max-w-2xl">
                    Precision calculators, converters, and in-depth editorial — built for people who need the right answer, fast.
                  </p>
                  <div className="flex flex-wrap gap-3">
                    <button onClick={() => navigate("tools")}
                      className="bg-[#4f46e5] text-white px-6 py-3.5 rounded-2xl font-semibold text-sm hover:bg-[#4338ca] transition-colors flex items-center gap-2 cursor-pointer shadow-xl shadow-indigo-200">
                      Open Tools <ArrowRight size={15} />
                    </button>
                    <button onClick={() => navigate("products")}
                      className="bg-white text-[#0f1523] border border-[#e4e8f0] px-6 py-3.5 rounded-2xl font-semibold text-sm hover:border-emerald-200 hover:bg-[#f8f9fb] transition-colors flex items-center gap-2 cursor-pointer">
                      Explore Products <ShoppingBag size={15} />
                    </button>
                    <button onClick={() => navigate("blog")}
                      className="bg-white text-[#0f1523] border border-[#e4e8f0] px-6 py-3.5 rounded-2xl font-semibold text-sm hover:border-cyan-200 hover:bg-[#f8f9fb] transition-colors cursor-pointer">
                      Read Articles
                    </button>
                  </div>
                </div>
              </div>
              <div className="absolute bottom-10 right-10 hidden lg:flex flex-col gap-3">
                {tools.slice(0, 2).map(t => {
                  const Icon = t.icon;
                  return (
                    <div key={t.id} className="bg-white border border-[#e4e8f0] rounded-2xl px-4 py-3 flex items-center gap-3 shadow-sm">
                      <div className="w-8 h-8 rounded-xl flex items-center justify-center" style={{ backgroundColor: t.bg }}>
                        <Icon size={15} style={{ color: t.color }} />
                      </div>
                      <span className="text-[#0f1523] text-sm font-medium">{t.name}</span>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-24">
              <div className="flex items-end justify-between mb-10">
                <div>
                  <div className="text-[#4f46e5] text-xs font-mono uppercase tracking-widest mb-2">Toolkit</div>
                  <h2 className="text-3xl sm:text-4xl font-bold text-[#0f1523]" style={{ fontFamily: "'Bricolage Grotesque', sans-serif" }}>Built for precision</h2>
                </div>
                <button onClick={() => navigate("tools")} className="text-[#6b7a99] text-sm hover:text-[#0f1523] flex items-center gap-1 transition-colors cursor-pointer">
                  All tools <ChevronRight size={14} />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {tools.map(t => {
                  const Icon = t.icon;
                  return (
                    <button key={t.id} onClick={() => navigate("tools", t.id)}
                      className="bg-white border border-[#e4e8f0] rounded-3xl p-6 text-left hover:border-indigo-200 hover:shadow-lg hover:shadow-indigo-50 transition-all group cursor-pointer shadow-sm">
                      <div className="w-12 h-12 rounded-2xl flex items-center justify-center mb-5 transition-transform duration-200 group-hover:scale-110" style={{ backgroundColor: t.bg }}>
                        <Icon size={22} style={{ color: t.color }} />
                      </div>
                      <div className="text-[#0f1523] font-semibold mb-1.5">{t.name}</div>
                      <div className="text-[#6b7a99] text-sm leading-snug">{t.desc}</div>
                    </button>
                  );
                })}
              </div>
            </section>

            <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-24">
              <div className="flex items-end justify-between mb-10">
                <div>
                  <div className="text-[#4f46e5] text-xs font-mono uppercase tracking-widest mb-2">Shop</div>
                  <h2 className="text-3xl sm:text-4xl font-bold text-[#0f1523]" style={{ fontFamily: "'Bricolage Grotesque', sans-serif" }}>
                    Explore Our Products
                  </h2>
                  <p className="text-[#6b7a99] text-sm mt-2">Products built to make everyday life easier.</p>
                </div>
                <button onClick={() => navigate("products")} className="text-[#6b7a99] text-sm hover:text-[#0f1523] flex items-center gap-1 transition-colors cursor-pointer">
                  Shop all <ChevronRight size={14} />
                </button>
              </div>

              {(() => {
                const readySlugs = new Set(["digital-product-playbook", "smart-parking-sticker", "moneyflow-budget-planner", "mira-and-the-moonlit-mermaid"]);
                const readyProducts = products.filter((product) => readySlugs.has(product.slug));

                return (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                    {readyProducts.map((product) => (
                      <div key={product.slug} className={readyProducts.length === 1 ? "sm:col-span-2 lg:col-span-3 flex justify-start" : ""}>
                        <div className={readyProducts.length === 1 ? "w-full max-w-md" : "w-full"}>
                          <ProductCard
                            product={product}
                            onOpen={(product) => routerNavigate(productPath(product.slug))}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })()}
            </section>

            {/* CUSTOMER ACCOUNT */}
            {tagsEnabled() && (
              <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-24">
                <div className="bg-white border border-[#e4e8f0] rounded-3xl shadow-sm p-6 sm:p-10 flex flex-col lg:flex-row lg:items-center gap-6 lg:gap-10">
                  <div className="flex-1">
                    <h2 className="text-2xl sm:text-3xl font-bold text-[#0f1523] mb-2" style={{ fontFamily: "'Bricolage Grotesque', sans-serif" }}>
                      Already have a Smart Parking Sticker?
                    </h2>
                    <p className="text-[#5d6b89] leading-relaxed max-w-2xl">
                      Sign in with Google to change your phone or vehicle number, turn on WhatsApp or an emergency contact, and see how often it's scanned.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-3">
                    <a href={accountUrl()} className="bg-[#4f46e5] text-white px-6 py-3.5 rounded-2xl font-semibold text-sm hover:bg-[#4338ca] transition-colors inline-flex items-center gap-2">
                      <User size={16} aria-hidden="true" /> {accountLabel}
                    </a>
                    <button onClick={() => routerNavigate(productPath("smart-parking-sticker"))} className="bg-white text-[#0f1523] border border-[#e4e8f0] px-6 py-3.5 rounded-2xl font-semibold text-sm hover:border-indigo-200 hover:bg-[#f8f9fb] transition-colors cursor-pointer">
                      Get a sticker
                    </button>
                  </div>
                </div>
              </section>
            )}

            <section className="bg-[#4f46e5] mx-4 sm:mx-8 lg:mx-16 rounded-3xl mb-24 px-8 py-10">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-8 text-center">
                {[{ num: String(tools.length), label: "Precision tools" }, { num: String(articles.length), label: "In-depth articles" }, { num: "100%", label: "Free to use" }, { num: String(products.filter((product) => ["digital-product-playbook", "smart-parking-sticker", "moneyflow-budget-planner", "mira-and-the-moonlit-mermaid"].includes(product.slug)).length), label: "Digital products" }].map(s => (
                  <div key={s.label}>
                    <div className="text-4xl font-bold text-white" style={{ fontFamily: "'Bricolage Grotesque', sans-serif" }}>{s.num}</div>
                    <div className="text-indigo-300 text-sm mt-1">{s.label}</div>
                  </div>
                ))}
              </div>
            </section>

            {/* SOCIAL COMMUNITY */}
            <section className="mx-4 sm:mx-8 lg:mx-16 mb-24 overflow-hidden rounded-[2rem] bg-[#0f1523] relative">
              <div className="absolute -top-24 -right-16 w-80 h-80 rounded-full bg-indigo-500/25 blur-3xl pointer-events-none" />
              <div className="absolute -bottom-28 left-1/4 w-72 h-72 rounded-full bg-pink-500/15 blur-3xl pointer-events-none" />
              <div className="relative grid grid-cols-1 lg:grid-cols-2 gap-10 items-center px-6 py-10 sm:px-10 sm:py-14 lg:px-14">
                <div className="max-w-xl">
                  <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 mb-5">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                    <span className="text-xs font-mono uppercase tracking-widest text-indigo-200">Join the community</span>
                  </div>
                  <h2 className="text-3xl sm:text-4xl lg:text-5xl font-bold leading-tight tracking-tight text-white mb-4" style={{ fontFamily: "'Bricolage Grotesque', sans-serif" }}>
                    Make life a little <span className="text-indigo-300">smarter.</span>
                  </h2>
                  <p className="text-slate-300 text-base sm:text-lg leading-relaxed max-w-lg">
                    Follow TheRichLifePlan for practical tutorials, useful tools, and the honest journey of building digital products from scratch.
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <a href="https://www.youtube.com/@therichlifeplan" target="_blank" rel="noopener noreferrer" aria-label="Follow TheRichLifePlan on YouTube (opens in a new tab)"
                    className="group rounded-2xl border border-white/10 bg-white/[0.06] p-5 sm:p-6 hover:bg-white/10 hover:border-red-400/40 transition-all duration-300">
                    <div className="flex items-center justify-between mb-6">
                      <div className="w-12 h-12 rounded-2xl bg-red-500/15 text-red-300 flex items-center justify-center group-hover:scale-105 transition-transform">
                        <Youtube size={25} aria-hidden="true" />
                      </div>
                      <ArrowRight size={18} className="text-slate-500 group-hover:text-white group-hover:translate-x-1 transition-all" aria-hidden="true" />
                    </div>
                    <div className="text-white text-lg font-semibold mb-1">Watch on YouTube</div>
                    <p className="text-slate-400 text-sm leading-relaxed">Step-by-step tutorials, experiments, and real creator updates.</p>
                    <div className="mt-5 text-sm font-semibold text-red-300">Explore the channel <span aria-hidden="true">↗</span></div>
                  </a>
                  <a href="https://www.instagram.com/the.richlifeplan" target="_blank" rel="noopener noreferrer" aria-label="Follow TheRichLifePlan on Instagram (opens in a new tab)"
                    className="group rounded-2xl border border-white/10 bg-white/[0.06] p-5 sm:p-6 hover:bg-white/10 hover:border-pink-400/40 transition-all duration-300">
                    <div className="flex items-center justify-between mb-6">
                      <div className="w-12 h-12 rounded-2xl bg-pink-500/15 text-pink-300 flex items-center justify-center group-hover:scale-105 transition-transform">
                        <Instagram size={25} aria-hidden="true" />
                      </div>
                      <ArrowRight size={18} className="text-slate-500 group-hover:text-white group-hover:translate-x-1 transition-all" aria-hidden="true" />
                    </div>
                    <div className="text-white text-lg font-semibold mb-1">Follow on Instagram</div>
                    <p className="text-slate-400 text-sm leading-relaxed">Quick ideas, bite-sized tips, and behind-the-scenes moments.</p>
                    <div className="mt-5 text-sm font-semibold text-pink-300">See what’s new <span aria-hidden="true">↗</span></div>
                  </a>
                </div>
              </div>
            </section>

            <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-24">
              <div className="flex items-end justify-between mb-10">
                <div>
                  <div className="text-[#06b6d4] text-xs font-mono uppercase tracking-widest mb-2">Editorial</div>
                  <h2 className="text-3xl sm:text-4xl font-bold text-[#0f1523]" style={{ fontFamily: "'Bricolage Grotesque', sans-serif" }}>Latest articles</h2>
                </div>
                <button onClick={() => navigate("blog")} className="text-[#6b7a99] text-sm hover:text-[#0f1523] flex items-center gap-1 transition-colors cursor-pointer">
                  All articles <ChevronRight size={14} />
                </button>
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
                <button onClick={() => openArticle(articles[0].id)}
                  className="lg:col-span-3 bg-white border border-[#e4e8f0] rounded-3xl overflow-hidden text-left hover:shadow-xl hover:shadow-indigo-50 transition-all group cursor-pointer shadow-sm">
                  <div className="aspect-video overflow-hidden bg-slate-100">
                    <img src={articles[0].image} alt={articles[0].title} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-700" />
                  </div>
                  <div className="p-6">
                    <div className="flex items-center gap-3 mb-3">
                      <span className="text-xs font-mono px-2.5 py-0.5 rounded-full font-medium" style={{ color: articles[0].tagColor, backgroundColor: articles[0].tagBg }}>{articles[0].tag}</span>
                      <span className="text-[#6b7a99] text-xs">{articles[0].category}</span>
                    </div>
                    <h3 className="text-[#0f1523] font-bold text-xl leading-snug mb-2 group-hover:text-[#4f46e5] transition-colors" style={{ fontFamily: "'Bricolage Grotesque', sans-serif" }}>
                      {articles[0].title}
                    </h3>
                    <p className="text-[#6b7a99] text-sm leading-relaxed line-clamp-2">{articles[0].excerpt}</p>
                    <div className="flex items-center gap-4 mt-5 text-xs text-[#c4cad9]">
                      <span>{articles[0].author}</span><span>{articles[0].date}</span><span>{articles[0].readTime} read</span>
                    </div>
                  </div>
                </button>
                <div className="lg:col-span-2 space-y-4">
                  {articles.slice(1, 4).map(a => (
                    <button key={a.id} onClick={() => openArticle(a.id)}
                      className="w-full bg-white border border-[#e4e8f0] rounded-2xl p-4 text-left hover:shadow-md hover:border-indigo-100 transition-all group cursor-pointer flex gap-4 items-start shadow-sm">
                      <div className="w-20 h-20 flex-shrink-0 rounded-xl overflow-hidden bg-slate-100">
                        <img src={a.image} alt={a.title} className="w-full h-full object-cover" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-[#6b7a99] text-xs mb-1">{a.category} · {a.readTime}</div>
                        <div className="text-[#0f1523] text-sm font-semibold leading-snug line-clamp-2 group-hover:text-[#4f46e5] transition-colors">{a.title}</div>
                        <div className="text-[#c4cad9] text-xs mt-1.5">{a.author}</div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </section>
          </div>
        )}

        {/* ATS RESUME CHECKER */}
        {page === "ats" && <ATSResumeChecker onBack={() => { setSelectedTool("fire"); routerNavigate("/tools"); }} />}

        {/* YOUTUBE SHORTS CHECKER */}
        {page === "shorts" && <ShortsChecker onBack={() => { setSelectedTool("fire"); routerNavigate("/tools"); }} />}

        {/* TOOLS PAGE */}
        {page === "tools" && (
          <div className="pt-16 min-h-screen bg-[#f8f9fb]">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
              {/* Tool Selector */}
              <div className="mb-12">
                <div className="text-[#0f1523] text-xs font-mono uppercase tracking-widest mb-4">Calculators</div>
                <h2 className="text-3xl font-bold text-[#0f1523] mb-4" style={{ fontFamily: "'Bricolage Grotesque', sans-serif" }}>Precision instruments</h2>
                <p className="text-[#6b7a99] mb-8 text-sm">Precision instruments for everyday calculations.</p>
                <div className="flex flex-wrap gap-2 mb-8">
                  {tools.map((t) => (
                    <button
                      key={t.id}
                      onClick={() => { setSelectedTool(t.id); routerNavigate(pathForTool(t.id)); }}
                      className={`px-5 py-2.5 rounded-2xl text-sm font-medium transition-all cursor-pointer ${
                        activeTool === t.id ? "text-white shadow-lg" : "bg-white text-[#6b7a99] border border-[#e4e8f0] hover:border-indigo-200 hover:text-[#0f1523] shadow-sm"
                      }`}
                      style={activeTool === t.id ? { backgroundColor: t.color, boxShadow: `0 8px 20px ${t.color}30` } : {}}
                    >
                      {t.name}
                    </button>
                  ))}
                </div>
              </div>

              {/* Tool Display */}
              <div className="bg-white rounded-3xl p-8 border border-[#e4e8f0] shadow-sm">
                {activeTool === "fire" && <FIRECalculator currency={currency} setCurrency={setCurrency} />}
                {activeTool === "goal" && <GoalPlanner currency={currency} setCurrency={setCurrency} />}
                {activeTool === "bmi" && <BMICalculator />}
                {activeTool === "unit" && <UnitConverter />}
              </div>
            </div>
          </div>
        )}

        {/* PRODUCTS PAGE */}
        {page === "parking" && <ParkingScanPage encryptedPayload={parkingEncryptedPayload} />}
        {page === "parking-success" && <ParkingOrderSuccessPage />}
        {page === "parking-download" && <ParkingStickerDownloadPage />}
        {parkingActivationMode && (tagsEnabled() ? <RedirectToTagDashboard /> : <ParkingStickerBuilder key="parking-activation" activationMode onBack={() => routerNavigate(productPath("smart-parking-sticker"))} />)}

        {page === "products" && <ProductsPage onOpenProduct={(product) => routerNavigate(productPath(product.slug))} />}

        {page === "product" && parkingBuilderMode && (tagsEnabled() ? <ParkingTagCheckout onBack={() => routerNavigate(productPath("smart-parking-sticker"))} /> : <ParkingStickerBuilder key="parking-create" onBack={() => routerNavigate(productPath("smart-parking-sticker"))} />)}
        {page === "product" && routeProduct?.slug === "moneyflow-budget-planner" && moneyFlowCheckoutMode && <MoneyFlowCheckout onBack={() => routerNavigate(productPath("moneyflow-budget-planner"))} />}

        {page === "product" && routeProduct?.slug === "digital-product-playbook" && <DigitalProductPlaybookPage />}
        {page === "product" && routeProduct?.slug === "mira-and-the-moonlit-mermaid" && <KidsActivityBookPage onBack={() => routerNavigate(PRODUCTS_ROUTE)} />}

        {page === "product" && routeProduct && routeProduct.slug !== "digital-product-playbook" && routeProduct.slug !== "mira-and-the-moonlit-mermaid" && !parkingBuilderMode && !moneyFlowCheckoutMode && (
          <ProductDetailPage product={routeProduct} onBack={() => routerNavigate(PRODUCTS_ROUTE)} onPrimaryAction={routeProduct.slug === "smart-parking-sticker" ? () => routerNavigate(`${productPath(routeProduct.slug)}?mode=builder`) : routeProduct.slug === "moneyflow-budget-planner" ? () => routerNavigate(`${productPath(routeProduct.slug)}?checkout=1`) : undefined} onAlreadyPurchased={routeProduct.slug === "smart-parking-sticker" ? () => routerNavigate(PARKING_ACTIVATION_ROUTE) : undefined} />
        )}

        {page === "product" && !routeProduct && (
          <div className="min-h-screen bg-[#f8f9fb] pt-16 px-4 py-24 text-center">
            <h1 className="text-3xl font-bold text-[#0f1523]">Product not found</h1>
            <button onClick={() => routerNavigate(PRODUCTS_ROUTE)} className="mt-6 rounded-2xl bg-[#4f46e5] px-5 py-3 text-sm font-semibold text-white cursor-pointer">Back to products</button>
          </div>
        )}

        {/* BLOG PAGE */}
        {page === "blog" && <Blog onSelectArticle={openArticle} />}

        {/* CONTACT PAGE */}
        {page === "contact" && <ContactUsPage />}

        {/* LEGAL PAGES */}
        {page === "privacy" && <PrivacyPolicyPage />}
        {page === "terms" && <TermsOfServicePage />}
        {page === "refund" && <RefundPolicyPage />}

        {/* ARTICLE PAGE */}
        {page === "article" && activeArticleId && (
          <ArticleView
            articleId={activeArticleId}
            onNavigateToBlog={() => navigate("blog")}
            onNavigateToTools={() => navigate("tools", "fire")}
          />
        )}
      </main>

      {/* ─── FOOTER ───────────────────────────────────────────────── */}
      <footer className="bg-[#0f1523] text-white py-12 mt-auto">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
          <div className="text-2xl font-bold mb-2" style={{ fontFamily: "'Bricolage Grotesque', sans-serif" }}>
            {SITE_NAME}
          </div>
          <p className="text-[#c4cad9] text-sm mb-8">Free precision calculators for everyone.</p>
          <div className="flex justify-center gap-6 flex-wrap mb-6 text-sm">
            {navLinks.map(([p, label]) => (
              <button
                key={p}
                onClick={() => navigate(p)}
                className="text-[#c4cad9] hover:text-white transition-colors cursor-pointer"
              >
                {label}
              </button>
            ))}
            {tagsEnabled() && <a href={accountUrl()} className="text-[#c4cad9] hover:text-white transition-colors">{accountLabel}</a>}
          </div>
          <div className="flex justify-center items-center gap-5 flex-wrap mb-8">
            <a
              href="https://www.youtube.com/@therichlifeplan"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Visit TheRichLifePlan on YouTube (opens in a new tab)"
              className="inline-flex items-center gap-2 rounded-xl border border-white/10 px-4 py-2.5 text-sm text-[#c4cad9] hover:text-white hover:border-white/25 hover:bg-white/5 transition-colors"
            >
              <Youtube size={17} aria-hidden="true" />
              <span>YouTube</span>
            </a>
            <a
              href="https://www.instagram.com/the.richlifeplan"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Visit TheRichLifePlan on Instagram (opens in a new tab)"
              className="inline-flex items-center gap-2 rounded-xl border border-white/10 px-4 py-2.5 text-sm text-[#c4cad9] hover:text-white hover:border-white/25 hover:bg-white/5 transition-colors"
            >
              <Instagram size={17} aria-hidden="true" />
              <span>Instagram</span>
            </a>
          </div>
          <div className="flex justify-center gap-6 flex-wrap mb-8 text-sm">
            <Link to="/privacy" className="text-[#c4cad9] hover:text-white transition-colors">Privacy Policy</Link>
            <Link to="/terms" className="text-[#c4cad9] hover:text-white transition-colors">Terms of Service</Link>
            <Link to="/refund-policy" className="text-[#c4cad9] hover:text-white transition-colors">Refund Policy</Link>
          </div>
          <p className="text-[#6b7a99] text-xs">© {new Date().getFullYear()} {SITE_NAME}. Free tools, no sign-up needed.</p>
        </div>
      </footer>
    </div>
  );
}

/** "Already have a sticker?" goes to the tag dashboard once the ID-based tag service is on. */
function RedirectToTagDashboard() {
  useEffect(() => {
    window.location.replace(tagDashboardUrl());
  }, []);
  return null;
}
