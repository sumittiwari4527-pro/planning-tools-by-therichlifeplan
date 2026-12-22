import QRCode from "qrcode";
import { svgToDataUrl, type ParkingTheme } from "./parking";
import { buildParkingTemplateSvg } from "./parkingTemplates";

/**
 * Base URL of the ID-based tag service (tags-worker), e.g. https://tag.richlifetools.com.
 * When this is empty the site keeps using the old encrypted-QR stickers and builder.
 */
export const TAGS_BASE_URL = String(import.meta.env.VITE_TAGS_BASE_URL || "")
  .trim()
  .replace(/\/+$/, "");

export const tagsEnabled = () => TAGS_BASE_URL.length > 0;

/** Price per sticker in rupees. Must match api/razorpay/tag-create-order.ts. */
export const TAG_UNIT_PRICE = { digital: 99, physical: 399 } as const;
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
  theme: ParkingTheme;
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

/** Builds the full sticker artwork with a QR pointing at a short tag URL. */
export const buildStickerForUrl = async (url: string, theme: ParkingTheme) => {
  const qr = await QRCode.toDataURL(url, {
    errorCorrectionLevel: "H",
    margin: 2,
    width: 720,
    color: { dark: "#071421", light: "#ffffff" },
  });
  return svgToDataUrl(await buildParkingTemplateSvg({ theme, qrDataUrl: qr }));
};

export const downloadDataUrl = async (dataUrl: string, filename: string) => {
  const blob = await (await fetch(dataUrl)).blob();
  const href = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = href;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(href), 1000);
};

/** Opens a print-ready page (2 stickers per row on A4). In the print dialog, choose "Save as PDF" to keep a file. */
export const printStickers = (images: { id: string; src: string }[], title: string) => {
  const win = window.open("", "_blank");
  if (!win) return false;
  const cells = images
    .map((i) => `<figure><img src="${i.src}" alt="Sticker ${i.id}"><figcaption>${i.id}</figcaption></figure>`)
    .join("");
  win.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${title}</title><style>
    @page { size: A4; margin: 10mm; }
    body { margin: 0; font-family: Arial, sans-serif; }
    p { font-size: 11pt; margin: 0 0 6mm; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 6mm; }
    figure { margin: 0; break-inside: avoid; text-align: center; }
    img { width: 100%; height: auto; display: block; }
    figcaption { font: 8pt monospace; color: #666; margin-top: 1mm; }
    @media print { p { display: none; } }
  </style></head><body><p>Use your browser's print dialog. Choose "Save as PDF" to keep a file, or print directly.</p><div class="grid">${cells}</div>
  <script>window.onload = function () { setTimeout(function () { window.print(); }, 300); };<\/script></body></html>`);
  win.document.close();
  return true;
};
