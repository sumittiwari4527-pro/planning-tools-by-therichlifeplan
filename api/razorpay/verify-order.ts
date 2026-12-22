import { createHmac, timingSafeEqual } from "node:crypto";

const json = (res: any, status: number, body: unknown) => {
  res.status(status).setHeader("Content-Type", "application/json").json(body);
};

const getCredentials = () => {
  const keyId = process.env.RAZORPAY_KEY_ID?.trim();
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();
  if (!keyId || !keySecret) throw new Error("Razorpay server credentials are not configured.");
  return { keyId, keySecret };
};

const safeEqualHex = (a: string, b: string) => {
  if (!/^[a-f0-9]{64}$/i.test(a) || !/^[a-f0-9]{64}$/i.test(b)) return false;
  return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
};

const fetchRazorpay = async (url: string, keyId: string, keySecret: string) => {
  const auth = Buffer.from(`${keyId}:${keySecret}`).toString("base64");
  return fetch(url, {
    headers: {
      Authorization: `Basic ${auth}`,
      Accept: "application/json",
    },
  });
};

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return json(res, 405, { error: "Method not allowed." });
  }

  const body = req.body || {};
  const orderId = String(body.razorpay_order_id || "");
  const paymentId = String(body.razorpay_payment_id || "");
  const signature = String(body.razorpay_signature || "");
  if (!orderId || !paymentId || !signature) {
    return json(res, 400, { error: "Missing Razorpay payment verification parameters." });
  }

  try {
    const { keyId, keySecret } = getCredentials();
    const expectedSignature = createHmac("sha256", keySecret).update(`${orderId}|${paymentId}`).digest("hex");
    if (!safeEqualHex(expectedSignature, signature)) {
      return json(res, 401, { error: "Invalid Razorpay payment signature." });
    }

    const orderResponse = await fetchRazorpay(
      `https://api.razorpay.com/v1/orders/${encodeURIComponent(orderId)}`,
      keyId,
      keySecret
    );
    const order = await orderResponse.json();
    if (!orderResponse.ok) return json(res, 502, { error: "Unable to fetch the Razorpay order." });

    const paymentsResponse = await fetchRazorpay(
      `https://api.razorpay.com/v1/orders/${encodeURIComponent(orderId)}/payments`,
      keyId,
      keySecret
    );
    const payments = await paymentsResponse.json();
    if (!paymentsResponse.ok) return json(res, 502, { error: "Unable to fetch Razorpay payment details." });

    const notes = order.notes || {};
    const physicalOrder = notes.deliveryType === "physical";
    // Digital is ₹199 (create-order.ts). ₹99 is still accepted so buyers who paid the old price can get their sticker.
    const allowedAmounts = physicalOrder ? [39900] : [9900, 19900];
    const expectedAmount = allowedAmounts.includes(order.amount) ? order.amount : -1;
    const capturedPayment = Array.isArray(payments?.items) ? payments.items.find((payment: any) => payment.order_id === orderId && payment.id === paymentId && payment.amount === expectedAmount && payment.currency === "INR" && payment.status === "captured") : null;
    if (order.id !== orderId || order.amount !== expectedAmount || order.currency !== "INR" || notes.product !== "smart-parking-sticker" || (physicalOrder && (notes.country !== "India" || String(notes.addressLine || "").length < 5 || !/^[1-9][0-9]{5}$/.test(String(notes.pincode || "")) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(notes.shippingEmail || "")) || !/^\+?[0-9]{7,15}$/.test(String(notes.shippingPhone || "")))) || !capturedPayment) {
      return json(res, 402, { error: "Razorpay payment has not been captured for this order." });
    }

    return json(res, 200, {
      paid: true,
      orderId,
      paymentId: capturedPayment.id,
      name: String(notes.name || ""),
      phone: String(notes.phone || ""),
      email: String(notes.email || ""),
      vehicle: String(notes.vehicle || ""),
      theme: notes.theme === "light" || notes.theme === "dark" || notes.theme === "physical" ? notes.theme : "dark",
      deliveryType: physicalOrder ? "physical" : "digital",
      addressLine: String(notes.addressLine || ""), shippingEmail: String(notes.shippingEmail || ""), shippingPhone: String(notes.shippingPhone || ""), city: String(notes.city || ""), state: String(notes.state || ""),
      pincode: String(notes.pincode || ""), country: String(notes.country || ""),
    });
  } catch (error) {
    return json(res, 500, {
      error: error instanceof Error ? error.message : "Unable to verify Razorpay order.",
    });
  }
}
