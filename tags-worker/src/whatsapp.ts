// WhatsApp alerts through Meta's Cloud API. Off until all four secrets below are set.
import type { Bindings } from "./env";
import { isReply, type Reply } from "./alert-rules";
import { hmacSha256Hex, timingSafeEqualStr, whatsappDigits } from "./util";

const VERSION = "v27.0";
/** Must match the template approved in WhatsApp Manager. See "WhatsApp alerts" in README.md. */
const TEMPLATE = "vehicle_alert";
const LANGUAGE = "en";
/** In the same order as the template's buttons. */
const BUTTONS: { reply: Reply; label: string }[] = [
  { reply: "coming5", label: "Coming in 5 min" },
  { reply: "coming15", label: "Coming in 15 min" },
  { reply: "cant", label: "Can't come now" },
];

export const whatsappReady = (env: Bindings) => !!(env.WHATSAPP_TOKEN && env.WHATSAPP_PHONE_ID && env.WHATSAPP_APP_SECRET && env.WHATSAPP_VERIFY_TOKEN);

// Meta refuses line breaks and long runs of spaces inside a template's blanks.
const blank = (text: string) => ({ type: "text", text: text.replace(/\s+/g, " ").trim().slice(0, 60) || "there" });

/** Returns WhatsApp's message ID, or null if it wasn't accepted. */
export const sendWhatsApp = async (env: Bindings, to: string, fill: { name: string; vehicle: string; message: string }, replyKey: string) => {
  try {
    const res = await fetch(`${env.WHATSAPP_API_BASE || "https://graph.facebook.com"}/${VERSION}/${env.WHATSAPP_PHONE_ID}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${env.WHATSAPP_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to: whatsappDigits(to),
        type: "template",
        template: {
          name: TEMPLATE,
          language: { code: LANGUAGE },
          components: [
            { type: "body", parameters: [blank(fill.name), blank(fill.vehicle), blank(fill.message)] },
            ...BUTTONS.map((b, i) => ({ type: "button", sub_type: "quick_reply", index: String(i), parameters: [{ type: "payload", payload: `${b.reply}:${replyKey}` }] })),
          ],
        },
      }),
      signal: AbortSignal.timeout(8000),
    });
    const body = (await res.json().catch(() => ({}))) as { messages?: { id?: string }[]; error?: { message?: string; code?: number } };
    if (res.ok && body.messages?.[0]?.id) return body.messages[0].id;
    console.error("WhatsApp not accepted", res.status, body.error?.code, body.error?.message);
  } catch (error) {
    console.error("WhatsApp failed", error);
  }
  return null;
};

export const isFromMeta = async (env: Bindings, body: string, signature: string) =>
  timingSafeEqualStr(`sha256=${await hmacSha256Hex(env.WHATSAPP_APP_SECRET!, body)}`, signature);

export type Incoming =
  | { kind: "reply"; from: string; reply: Reply; replyKey: string; messageId: string }
  | { kind: "stop"; from: string }
  | { kind: "failed"; messageId: string };

/** The parts of a webhook we act on. Everything else (other chats, "delivered", "read") is ignored. */
export const readWebhook = (event: any, phoneId: string): Incoming[] => {
  const out: Incoming[] = [];
  for (const entry of event?.entry ?? []) {
    for (const change of entry?.changes ?? []) {
      const v = change?.value;
      if (String(v?.metadata?.phone_number_id ?? "") !== phoneId) continue;
      for (const s of v.statuses ?? []) if (s?.status === "failed" && s.id) out.push({ kind: "failed", messageId: String(s.id) });
      for (const m of v.messages ?? []) {
        const from = String(m?.from ?? "");
        if (m?.type === "button") {
          const [reply, replyKey = ""] = String(m.button?.payload ?? "").split(":");
          // Meta can send the button's words instead of our payload. Then the message it answers tells us which alert.
          const found = isReply(reply) ? reply : BUTTONS.find((b) => b.label === m.button?.text)?.reply;
          if (found) out.push({ kind: "reply", from, reply: found, replyKey: isReply(reply) ? replyKey : "", messageId: String(m.context?.id ?? "") });
        } else if (m?.type === "text" && /^\s*(stop|unsubscribe)\b/i.test(String(m.text?.body ?? ""))) out.push({ kind: "stop", from });
      }
    }
  }
  return out;
};
