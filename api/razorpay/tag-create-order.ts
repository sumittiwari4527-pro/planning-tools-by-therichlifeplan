// Creates the Razorpay order for ID-based Smart Parking stickers (buy first, activate later).
// The price is worked out here from the quantity, never taken from the browser.
// Prices must match UNIT_PRICE in tags-worker/src/razorpay.ts.

const UNIT_PRICE = { digital: 9900, physical: 39900 } as const;
const MAX_QUANTITY = 50;

const json = (res: any, status: number, body: unknown) => {
  res.status(status).setHeader("Content-Type", "application/json").json(body);
};

const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) && v.length <= 120;
const isPhone = (v: string) => /^\+?[0-9]{7,15}$/.test(v);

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

    const amount = UNIT_PRICE[delivery] * quantity;
    const response = await fetch("https://api.razorpay.com/v1/orders", {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        amount,
        currency: "INR",
        receipt: `RLT-${crypto.randomUUID().replace(/-/g, "").slice(0, 30)}`,
        partial_payment: false,
        notes: {
          product: "smart-tag-order",
          deliveryType: delivery,
          quantity: String(quantity),
          theme,
          email,
          phone,
          ...(delivery === "physical"
            ? { shippingName: ship.name, addressLine: ship.addressLine, city: ship.city, state: ship.state, pincode: ship.pincode, country: "India" }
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
