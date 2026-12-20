import type { Bindings } from "./env";

export type OrderEmail = {
  to: string;
  vehicle: string;
  orderId: string;
  delivery: "digital" | "physical" | string;
  scanUrl: string;
  /** One-time link that adds the sticker to their account. Null if already claimed. */
  claimUrl: string | null;
  dashboardUrl: string;
  downloadUrl: string;
};

const esc = (v: string) =>
  v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export const orderEmailContent = (e: OrderEmail) => {
  const physical = e.delivery === "physical";
  const manageUrl = e.claimUrl || e.dashboardUrl;
  const subject = `Your Smart Parking Sticker for ${e.vehicle || "your vehicle"} is ready`;

  const text = [
    `Thanks for your order! (Order ${e.orderId})`,
    "",
    physical
      ? "We'll print your sticker and post it to you. You can already set it up:"
      : `Download your sticker: ${e.downloadUrl}`,
    "",
    `Manage your sticker (change your number, turn on WhatsApp or an emergency contact, or turn it off if it's lost):`,
    manageUrl,
    "",
    `Tip: sign in with Google using this email address (${e.to}) and your sticker appears in your account automatically.`,
    "",
    `Your sticker's link: ${e.scanUrl}`,
    "",
    "Need help? Just reply to this email.",
    "RichLifeTools",
  ].join("\n");

  const button = (href: string, label: string, bg: string) =>
    `<a href="${esc(href)}" style="display:inline-block;background:${bg};color:#ffffff;text-decoration:none;font-weight:700;padding:14px 22px;border-radius:12px;margin:6px 0">${label}</a>`;

  const html = `<!doctype html><html><body style="margin:0;background:#f6f8fb;font-family:Arial,Helvetica,sans-serif;color:#0f1523">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border:1px solid #e4e8f0;border-radius:20px;overflow:hidden">
<tr><td style="background:#071421;color:#ffffff;padding:24px">
  <div style="font-weight:700;font-size:16px">TheRichLifePlan · Smart Parking</div>
  <div style="font-size:24px;font-weight:800;margin-top:16px">Your sticker is ready 🎉</div>
  <div style="color:#cbd5e1;font-size:14px;margin-top:6px">Vehicle ${esc(e.vehicle)} · Order ${esc(e.orderId)}</div>
</td></tr>
<tr><td style="padding:24px;font-size:15px;line-height:1.55">
  ${physical
    ? `<p style="margin:0 0 12px">We'll print your sticker and post it to you. You can set it up now:</p>`
    : `<p style="margin:0 0 8px">Download your sticker, print it and stick it inside your windshield:</p>${button(e.downloadUrl, "Download sticker", "#071421")}`}
  <p style="margin:18px 0 8px"><b>Manage your sticker anytime.</b> Change your number, turn on WhatsApp or an emergency contact, see scans, or turn it off if it's lost. No reprint needed.</p>
  ${button(manageUrl, "Manage your sticker", "#00b968")}
  <p style="margin:18px 0 0;font-size:13px;color:#6b7a99">Tip: sign in with Google using <b>${esc(e.to)}</b> and your sticker appears in your account automatically.</p>
  <p style="margin:12px 0 0;font-size:13px;color:#6b7a99">Your sticker's link: <a href="${esc(e.scanUrl)}" style="color:#008d50">${esc(e.scanUrl)}</a></p>
</td></tr>
<tr><td style="padding:16px 24px;border-top:1px solid #e4e8f0;font-size:12px;color:#6b7a99">Need help? Just reply to this email. · RichLifeTools</td></tr>
</table></td></tr></table></body></html>`;

  return { subject, text, html };
};

/** Sends via Resend. Returns false (and logs) when email isn't configured or the send fails. */
export const sendOrderEmail = async (env: Bindings, e: OrderEmail) => {
  const { subject, text, html } = orderEmailContent(e);
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM) {
    console.log(`[email skipped: RESEND_API_KEY/EMAIL_FROM not set] to=${e.to} subject="${subject}"\n${text}`);
    return false;
  }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
      // Stops Resend sending a duplicate if this request is retried.
      "Idempotency-Key": `order-email-${e.orderId}`,
    },
    body: JSON.stringify({
      from: env.EMAIL_FROM,
      to: [e.to],
      ...(env.EMAIL_REPLY_TO ? { reply_to: env.EMAIL_REPLY_TO } : {}),
      subject,
      text,
      html,
    }),
  });
  if (!res.ok) {
    console.error(`Order email failed (${res.status}): ${await res.text()}`);
    return false;
  }
  return true;
};
