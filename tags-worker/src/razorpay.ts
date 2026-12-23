import { cleanEmail, cleanPhone, hmacSha256Hex, timingSafeEqualStr } from "./util";

/** Ticket designs, then the first designs (kept so older orders still load). */
const THEMES = ["lime", "white", "green", "bike", "dark", "light", "physical"];

/** Price per sticker in paise. Must match api/razorpay/tag-create-order.ts on the website. */
export const UNIT_PRICE = { digital: 9900, physical: 39900 } as const;
export const MAX_QUANTITY = 50;

export type VerifiedTagOrder = {
  orderId: string;
  paymentId: string;
  delivery: "digital" | "physical";
  theme: string;
  quantity: number;
  amount: number;
  buyerPhone: string;
  /** Every email on the order (lowercase). Signing in with one of these can activate its stickers. */
  emails: string[];
};

/** The payment will never match a sticker order, so retrying won't help. */
export class NotATagOrder extends Error {}

type Creds = { keyId: string; keySecret: string; apiBase?: string };

const fetchRazorpay = async (path: string, { keyId, keySecret, apiBase }: Creds) => {
  const res = await fetch(`${apiBase || "https://api.razorpay.com/v1"}/${path}`, {
    headers: { Authorization: `Basic ${btoa(`${keyId}:${keySecret}`)}`, Accept: "application/json" },
  });
  if (!res.ok) throw new Error(`Razorpay request failed (${res.status}).`);
  return res.json<any>();
};

/**
 * Verifies the checkout signature, then re-reads the order and payment from Razorpay
 * so nothing from the browser is trusted except the three IDs.
 */
export const verifyTagOrderPayment = async (
  proof: { orderId: string; paymentId: string; signature: string },
  creds: Creds
): Promise<VerifiedTagOrder> => {
  const { orderId, paymentId, signature } = proof;
  if (!/^order_[A-Za-z0-9]+$/.test(orderId) || !/^pay_[A-Za-z0-9]+$/.test(paymentId) || !/^[a-f0-9]{64}$/i.test(signature)) {
    throw new Error("Invalid payment details.");
  }

  const expected = await hmacSha256Hex(creds.keySecret, `${orderId}|${paymentId}`);
  if (!timingSafeEqualStr(expected, signature.toLowerCase())) throw new Error("Invalid payment signature.");

  return loadPaidTagOrder(orderId, paymentId, creds);
};

/** Reads an order and its payment from Razorpay and checks they are a fully paid sticker order. */
export const loadPaidTagOrder = async (orderId: string, paymentId: string, creds: Creds): Promise<VerifiedTagOrder> => {
  const [order, payment] = await Promise.all([
    fetchRazorpay(`orders/${encodeURIComponent(orderId)}`, creds),
    fetchRazorpay(`payments/${encodeURIComponent(paymentId)}`, creds),
  ]);

  const notes = order.notes || {};
  if (notes.product !== "smart-tag-order") throw new NotATagOrder("This payment isn't for a Smart Parking Sticker.");
  const delivery: "digital" | "physical" = notes.deliveryType === "physical" ? "physical" : "digital";
  const quantity = Number(notes.quantity);

  const valid =
    Number.isInteger(quantity) &&
    quantity >= 1 &&
    quantity <= MAX_QUANTITY &&
    order.id === orderId &&
    order.currency === "INR" &&
    order.amount === UNIT_PRICE[delivery] * quantity &&
    payment.id === paymentId &&
    payment.order_id === orderId &&
    payment.status === "captured" &&
    payment.currency === "INR" &&
    payment.amount === order.amount;

  if (!valid) throw new Error("This payment has not been captured for a Smart Parking Sticker order.");

  // Razorpay uses void@razorpay.com when the customer gave no email at checkout.
  const emails = [
    ...new Set(
      [notes.email, notes.shippingEmail, payment.email]
        .map((e) => cleanEmail(e).toLowerCase())
        .filter((e) => e && e !== "void@razorpay.com")
    ),
  ];

  return {
    orderId,
    paymentId,
    delivery,
    theme: THEMES.includes(notes.theme) ? notes.theme : "lime",
    quantity,
    amount: order.amount,
    buyerPhone: cleanPhone(notes.phone),
    emails,
  };
};

/** Checks the checkout signature only. Used once the order is already saved and verified. */
export const checkPaymentSignature = async (
  proof: { orderId: string; paymentId: string; signature: string },
  keySecret: string
) => {
  if (!/^order_[A-Za-z0-9]+$/.test(proof.orderId) || !/^pay_[A-Za-z0-9]+$/.test(proof.paymentId)) return false;
  const expected = await hmacSha256Hex(keySecret, `${proof.orderId}|${proof.paymentId}`);
  return timingSafeEqualStr(expected, String(proof.signature).toLowerCase());
};
