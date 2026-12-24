// Creates the Razorpay order for ID-based Smart Parking stickers (buy first, activate later).
// Prices come from the tag service (admin dashboard → Countries), never from the browser.

const TAGS_BASE_URL = (process.env.VITE_TAGS_BASE_URL || "https://tag.richlifetools.com").trim().replace(/\/+$/, "");
/** Used only if the tag service is older than this code and has no price list yet. */
const FIRST_PRICES = { digital: 9900, physical: 39900 } as const;
const MAX_QUANTITY = 50;

const json = (res: any, status: number, body: unknown) => {
  res.status(status).setHeader("Content-Type", "application/json").json(body);
};

const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) && v.length <= 120;
const isPhone = (v: string) => /^\+?[0-9]{7,15}$/.test(v);

/** Price per sticker for a country. Null = not sold there. */
const priceFor = async (delivery: "digital" | "physical", country: string): Promise<{ unit: number; currency: string } | null> => {
  const response = await fetch(`${TAGS_BASE_URL}/api/store?country=${encodeURIComponent(country)}`, { signal: AbortSignal.timeout(8000) });
  if (response.status === 404) return { unit: FIRST_PRICES[delivery], currency: "INR" };
  if (!response.ok) throw new Error("Prices couldn't be loaded, so we haven't started the payment. Please try again.");
  const store = await response.json();
  const product = store?.products?.[delivery];
  if (!product?.on) return null;
  if (!Number.isInteger(product.price) || product.price <= 0 || !/^[A-Z]{3}$/.test(store.currency)) throw new Error("Prices couldn't be loaded. Please try again.");
  return { unit: product.price, currency: store.currency };
};

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return json(res, 405, { error: "Method not allowed." });
  }

  try {
    const keyId = process.env.RAZORPAY_KEY_ID?.trim();
    const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();
    if (!keyId || !keySecret) throw new Error("Razorpay server credentials are not configured.");

    const body = req.body || {};
    const delivery: "digital" | "physical" = body.deliveryType === "physical" ? "physical" : "digital";
    const quantity = Number(body.quantity);
    const theme = ["lime", "white", "green", "bike"].includes(body.theme) ? body.theme : "lime";
    const email = String(body.email || "").trim();
    const phone = String(body.phone || "").trim().replace(/[\s()-]/g, "");

    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) {
      return json(res, 400, { error: `Choose between 1 and ${MAX_QUANTITY} stickers. For more, contact us for a bulk quote.` });
    }
    if (!isEmail(email)) return json(res, 400, { error: "Enter a valid email address." });
    if (!isPhone(phone)) return json(res, 400, { error: "Enter a valid phone number with country code." });

    const ship = {
      name: String(body.name || "").trim(),
      addressLine: String(body.addressLine || "").trim(),
      city: String(body.city || "").trim(),
      state: String(body.state || "").trim(),
      pincode: String(body.pincode || "").trim(),
    };
    if (delivery === "physical") {
      if (ship.name.length < 2 || ship.name.length > 80) return json(res, 400, { error: "Enter the name for delivery." });
      if (ship.addressLine.length < 5 || ship.addressLine.length > 200) return json(res, 400, { error: "Enter a valid delivery address." });
      if (ship.city.length < 2 || ship.city.length > 80) return json(res, 400, { error: "Enter a valid delivery city." });
      if (ship.state.length < 2 || ship.state.length > 80) return json(res, 400, { error: "Enter a valid delivery state." });
      if (!/^[1-9][0-9]{5}$/.test(ship.pincode)) return json(res, 400, { error: "Enter a valid 6-digit Indian PIN code." });
    }

    // Printed stickers are posted in India, so they always use India's price.
    const country = delivery === "physical" ? "IN" : /^[A-Z]{2}$/.test(String(body.buyerCountry)) ? String(body.buyerCountry) : "";
    const price = await priceFor(delivery, country);
    if (!price) return json(res, 409, { error: "This isn't on sale in your country right now." });
    if (body.unitPrice !== undefined && (Number(body.unitPrice) !== price.unit || body.currency !== price.currency)) {
      return json(res, 409, { error: "The price has just changed. Please check the new total and try again." });
    }
    const amount = price.unit * quantity;
    const response = await fetch("https://api.razorpay.com/v1/orders", {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        amount,
        currency: price.currency,
        receipt: `RLT-${crypto.randomUUID().replace(/-/g, "").slice(0, 30)}`,
        partial_payment: false,
        notes: {
          product: "smart-tag-order",
          deliveryType: delivery,
          quantity: String(quantity),
          unitPrice: String(price.unit),
          country,
          theme,
          email,
          phone,
          ...(delivery === "physical"
            ? { shippingName: ship.name, addressLine: ship.addressLine, city: ship.city, state: ship.state, pincode: ship.pincode }
            : {}),
        },
      }),
    });

    const data = await response.json();
    if (!response.ok || !data?.id) {
      return json(res, 502, { error: data?.error?.description || "Unable to create Razorpay order." });
    }
    return json(res, 200, { keyId, orderId: data.id, amount: data.amount, currency: data.currency });
  } catch (error) {
    return json(res, 500, { error: error instanceof Error ? error.message : "Unable to create Razorpay order." });
  }
}
