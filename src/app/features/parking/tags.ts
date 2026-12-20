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
  dashboardUrl: string;
  stickers: { id: string; status: string; scanUrl: string; activateUrl: string | null }[];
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

export const tagScanUrl = (tagId: string) => `${TAGS_BASE_URL}/${tagId}`;
export const tagDemoUrl = () => `${TAGS_BASE_URL}/demo`;
export const tagDashboardUrl = () => `${TAGS_BASE_URL}/dashboard`;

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
