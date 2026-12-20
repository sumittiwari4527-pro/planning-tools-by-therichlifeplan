import QRCode from "qrcode";
import { svgToDataUrl, type ParkingTheme } from "./parking";
import { buildParkingTemplateSvg } from "./parkingTemplates";

/**
 * Base URL of the ID-based tag service (tags-worker), e.g. https://tag.richlifetools.com.
 * When this is empty the site keeps using the old encrypted-QR stickers.
 */
export const TAGS_BASE_URL = String(import.meta.env.VITE_TAGS_BASE_URL || "")
  .trim()
  .replace(/\/+$/, "");

export const tagsEnabled = () => TAGS_BASE_URL.length > 0;

export type RegisteredTag = {
  tagId: string;
  scanUrl: string;
  claimUrl: string | null;
  manageUrl: string;
  delivery: "digital" | "physical";
  theme: ParkingTheme;
  vehicle: string;
};

export type RazorpayProof = {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
};

/** The tag service re-verifies the payment with Razorpay itself, then returns the sticker's short ID. */
export const registerTagForOrder = async (proof: RazorpayProof): Promise<RegisteredTag> => {
  const response = await fetch(`${TAGS_BASE_URL}/api/orders/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(proof),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.tagId || !result?.scanUrl) {
    throw new Error(result?.error || "Unable to create your sticker link.");
  }
  return result as RegisteredTag;
};

export const tagScanUrl = (tagId: string) => `${TAGS_BASE_URL}/${tagId}`;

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
