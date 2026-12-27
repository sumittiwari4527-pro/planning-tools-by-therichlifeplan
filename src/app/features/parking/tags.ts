import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { svgToDataUrl, type ParkingTheme } from "./parking";
import { buildParkingTemplateSvg } from "./parkingTemplates";
import type { StickerArt } from "./stickerArt.mjs";

/**
 * Base URL of the ID-based tag service (tags-worker), e.g. https://tag.richlifetools.com.
 * When this is empty the site keeps using the old encrypted-QR stickers and builder.
 */
export const TAGS_BASE_URL = String(import.meta.env.VITE_TAGS_BASE_URL || "")
  .trim()
  .replace(/\/+$/, "");

export const tagsEnabled = () => TAGS_BASE_URL.length > 0;

/** What is on sale in one country. Set in the admin dashboard under Countries. Prices are in the smallest unit (paise, cents). */
export type TagStore = {
  country: string;
  name: string;
  currency: string;
  products: Record<"digital" | "physical", { on: boolean; price: number }>;
  countries: { code: string; name: string }[];
};

/** Shown while the real one loads, and if it can't load. The server always checks the price again before payment. */
const INDIA_STORE: TagStore = {
  country: "IN",
  name: "India",
  currency: "INR",
  products: { digital: { on: true, price: 9900 }, physical: { on: true, price: 39900 } },
  countries: [],
};

/** Prices for the visitor's country, or for `country` if they picked one. */
export const useTagStore = (country?: string) => {
  const [store, setStore] = useState(INDIA_STORE);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!tagsEnabled()) return;
    let active = true;
    fetch(`${TAGS_BASE_URL}/api/store${country === undefined ? "" : `?country=${encodeURIComponent(country)}`}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((data) => active && setStore(data as TagStore))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [country, version]);
  return { store, reload: () => setVersion((v) => v + 1) };
};

/** 9900 INR → ₹99, 499 USD → $4.99 */
export const formatMoney = (amount: number, currency: string) =>
  new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", {
    style: "currency",
    currency,
    minimumFractionDigits: amount % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amount / 100);

export const TAG_MAX_QUANTITY = 50;

/** Session key holding the Razorpay proof between checkout and the order page. */
export const TAG_ORDER_PROOF_KEY = "richlifetools_tag_order_proof";
/** Session key holding the checkout phone, used to pre-fill the setup form. */
export const TAG_ORDER_CONTACT_KEY = "richlifetools_tag_order_contact";

/** Orders this size or larger use bulk mode: one print file, and each person sets up the sticker they get. */
export const TAG_BULK_FROM = 6;

export type RazorpayProof = {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
};

export type RegisteredTagOrder = {
  orderId: string;
  delivery: "digital" | "physical";
  quantity: number;
  theme: StickerTheme;
  openActivation: boolean;
  dashboardUrl: string;
  stickers: { id: string; status: string; scanUrl: string; activateUrl: string | null }[];
};

/** True when stickers can be created right now. Checked before payment, so nobody pays during an outage. */
export const tagServiceReady = async () => {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(`${TAGS_BASE_URL}/api/health`, { cache: "no-store", signal: controller.signal });
    return response.ok;
  } catch {
    return false;
  } finally {
    window.clearTimeout(timer);
  }
};

/** The tag service re-verifies the payment with Razorpay itself, then returns the order's stickers. */
export const registerTagOrder = async (proof: RazorpayProof): Promise<RegisteredTagOrder> => {
  const response = await fetch(`${TAGS_BASE_URL}/api/orders/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(proof),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.orderId) {
    throw new Error(result?.error || "We couldn't load your order. Please refresh the page.");
  }
  return result as RegisteredTagOrder;
};

export type TagSetupDetails = {
  vehicle_no: string;
  display_name: string;
  phone: string;
  show_call: boolean;
  whatsapp_enabled: boolean;
  emergency_enabled: boolean;
  emergency_name: string;
  emergency_phone: string;
};

/** Sets up one sticker from the order page. The payment proof shows it's the buyer, so no sign-in. */
export const setupTagFromOrder = async (proof: RazorpayProof, tagId: string, details: TagSetupDetails) => {
  const response = await fetch(`${TAGS_BASE_URL}/api/orders/setup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...proof, tagId, details }),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.ok) throw new Error(result?.error || "We couldn't save these details. Please try again.");
  return result as { ok: true; scanUrl: string };
};

export const tagScanUrl = (tagId: string) => `${TAGS_BASE_URL}/${tagId}`;
export const tagDemoUrl = () => `${TAGS_BASE_URL}/demo`;
export const tagDashboardUrl = () => `${TAGS_BASE_URL}/dashboard`;

/** Customer sign-in and dashboard. tag.example.com → account.example.com. */
export const accountUrl = () => `${TAGS_BASE_URL.replace("//tag.", "//account.")}/dashboard`;

/** Set by the account site at sign-in. Only picks the button label, never grants access. */
export const looksSignedIn = () => /(?:^|;\s*)rlt_signed_in=1/.test(document.cookie);

/** Ticket designs offered today. Artwork lives in stickerDesigns.json. */
export const TAG_DESIGNS = [
  { theme: "lime", label: "Lime", note: "Easiest to spot", size: "9.5 × 5.7 cm" },
  { theme: "white", label: "White", note: "Uses least ink", size: "9.5 × 5.7 cm" },
  { theme: "green", label: "Green", note: "Friendly tone", size: "9.5 × 5.7 cm" },
  { theme: "bike", label: "Bike", note: "For two-wheelers", size: "4.5 × 6.3 cm" },
] as const;

export type TagDesignTheme = (typeof TAG_DESIGNS)[number]["theme"];
/** Stickers sold before the ticket designs keep their original artwork. */
export type StickerTheme = TagDesignTheme | ParkingTheme;

const OLD_LABELS: Record<ParkingTheme, string> = { dark: "Dark", light: "Light", physical: "Clean" };
export const isTicketDesign = (theme: string): theme is TagDesignTheme => TAG_DESIGNS.some((d) => d.theme === theme);
export const isStickerTheme = (theme: string): theme is StickerTheme => isTicketDesign(theme) || theme in OLD_LABELS;
export const stickerLabel = (theme: StickerTheme) => TAG_DESIGNS.find((d) => d.theme === theme)?.label ?? OLD_LABELS[theme as ParkingTheme];

// Loaded only when a sticker is shown or downloaded.
const loadArt = async () => {
  const [draw, { default: art }] = await Promise.all([import("./stickerArt.mjs"), import("./stickerDesigns.json")]);
  return { draw, art: art as StickerArt };
};

/** Sticker picture (vector) with a QR pointing at a short tag URL. */
export const buildStickerForUrl = async (url: string, theme: StickerTheme, number?: number) => {
  if (isTicketDesign(theme)) {
    const { draw, art } = await loadArt();
    return svgToDataUrl(draw.stickerSvg(QRCode, art, theme, url, number));
  }
  const qr = await QRCode.toDataURL(url, {
    errorCorrectionLevel: "H",
    margin: 2,
    width: 720,
    color: { dark: "#071421", light: "#ffffff" },
  });
  return svgToDataUrl(await buildParkingTemplateSvg({ theme, qrDataUrl: qr }));
};

/** Older designs are pictures, so their PDF holds one picture per sticker at its real size. */
const oldDesignPdf = async (urls: string[], theme: ParkingTheme) => {
  const { PDFDocument } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  const mm = 72 / 25.4;
  const [w, h, perRow, perPage] = theme === "physical" ? [75, 75, 2, 6] : [95, 63.33, 2, 8];
  let page = doc.addPage([210 * mm, 297 * mm]);
  for (const [i, url] of urls.entries()) {
    if (i && i % perPage === 0) page = doc.addPage([210 * mm, 297 * mm]);
    const image = new Image();
    image.src = await buildStickerForUrl(url, theme);
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    canvas.getContext("2d")!.drawImage(image, 0, 0);
    const jpeg = await doc.embedJpg(canvas.toDataURL("image/jpeg", 0.95));
    const k = i % perPage;
    const left = (210 - perRow * w - 4) / 2 + (k % perRow) * (w + 4);
    const top = 8 + Math.floor(k / perRow) * (h + 4);
    page.drawImage(jpeg, { x: left * mm, y: (297 - top - h) * mm, width: w * mm, height: h * mm });
  }
  return doc.save();
};

/**
 * Downloads a print-ready PDF.
 * "home": A4 pages at actual size. "shop": one sticker per page, exact size, 3 mm bleed, CMYK (ticket designs only).
 */
export const downloadStickersPdf = async (stickers: { id: string; url: string; number?: number }[], theme: StickerTheme, mode: "home" | "shop" | "sheet", sheet?: { w: number; h: number; spaced?: boolean }) => {
  let bytes: Uint8Array;
  if (isTicketDesign(theme)) {
    const [{ draw, art }, PDFLib] = await Promise.all([loadArt(), import("pdf-lib")]);
    bytes = await draw.stickersPdf({ QRCode, PDFLib }, art, stickers, theme, mode, sheet);
  } else {
    bytes = await oldDesignPdf(stickers.map((s) => s.url), theme);
  }
  const href = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
  const link = document.createElement("a");
  link.href = href;
  const name = stickers.length > 1 ? `${stickers.length}-stickers` : stickers[0].id;
  link.download = `smart-parking-${name}-${stickerLabel(theme).toLowerCase()}-${mode === "shop" ? "print-shop" : mode === "sheet" && sheet ? `sheet-${Math.round(sheet.w)}x${Math.round(sheet.h)}mm${sheet.spaced ? "-with-space" : ""}` : "A4"}.pdf`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(href), 10000);
};
