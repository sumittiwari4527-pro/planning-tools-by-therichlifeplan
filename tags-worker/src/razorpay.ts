import { cleanEmail, cleanPhone, cleanText, hmacSha256Hex, timingSafeEqualStr } from "./util";

// Paise amounts accepted per delivery type.
// 19900 is kept so orders placed when the digital sticker cost ₹199 still verify.
const ALLOWED_AMOUNTS: Record<"digital" | "physical", number[]> = {
  digital: [9900, 19900],
  physical: [39900],
};

export type VerifiedParkingOrder = {
  orderId: string;
  paymentId: string;
  delivery: "digital" | "physical";
  theme: string;
  name: string;
  phone: string;
  email: string;
  vehicle: string;
  /** Best address to send the order email to. */
  contactEmail: string;
  /** Every email on the order (lowercase), used to link the sticker to the buyer's account. */
  emails: string[];
};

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
export const verifyParkingPayment = async (
  proof: { orderId: string; paymentId: string; signature: string },
  creds: Creds
): Promise<VerifiedParkingOrder> => {
  const { orderId, paymentId, signature } = proof;
  if (!/^order_[A-Za-z0-9]+$/.test(orderId) || !/^pay_[A-Za-z0-9]+$/.test(paymentId) || !/^[a-f0-9]{64}$/i.test(signature)) {
    throw new Error("Invalid payment details.");
  }

  const expected = await hmacSha256Hex(creds.keySecret, `${orderId}|${paymentId}`);
  if (!timingSafeEqualStr(expected, signature.toLowerCase())) throw new Error("Invalid payment signature.");

  const [order, payment] = await Promise.all([
    fetchRazorpay(`orders/${encodeURIComponent(orderId)}`, creds),
    fetchRazorpay(`payments/${encodeURIComponent(paymentId)}`, creds),
  ]);

  const notes = order.notes || {};
  const delivery: "digital" | "physical" = notes.deliveryType === "physical" ? "physical" : "digital";

  const valid =
    notes.product === "smart-parking-sticker" &&
    order.id === orderId &&
    order.currency === "INR" &&
    ALLOWED_AMOUNTS[delivery].includes(order.amount) &&
    payment.id === paymentId &&
    payment.order_id === orderId &&
    payment.status === "captured" &&
    payment.currency === "INR" &&
    payment.amount === order.amount;

  if (!valid) throw new Error("This payment has not been captured for a Smart Parking Sticker order.");

  // Razorpay uses void@razorpay.com when the customer gave no email at checkout.
  const candidates = [notes.email, notes.shippingEmail, payment.email]
    .map((e) => cleanEmail(e).toLowerCase())
    .filter((e) => e && e !== "void@razorpay.com");
  const emails = [...new Set(candidates)];

  return {
    orderId,
    contactEmail: emails[0] ?? "",
    emails,
    paymentId,
    delivery,
    theme: ["dark", "light", "physical"].includes(notes.theme) ? notes.theme : "dark",
    name: cleanText(notes.name, 80),
    phone: cleanPhone(notes.phone),
    email: cleanEmail(notes.email),
    vehicle: cleanText(notes.vehicle, 40).toUpperCase(),
  };
};
