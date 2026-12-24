// Permission to send offers. Service messages (orders, free period ending) don't use this.
export const CHANNELS = ["email", "whatsapp"] as const;
export type Channel = (typeof CHANNELS)[number];

/** Saved word for word with each answer. If you change it, old answers keep the text people saw. */
export const CONSENT_QUESTION = "Would you like offers and news about other RichLifeTools products?";
export const CONSENT_NOTE = "Optional. Your sticker works the same either way, and you can change this any time in your account.";
export const consentLabel = (channel: Channel, address: string) => (channel === "email" ? `Yes, email me at ${address}` : `Yes, message me on WhatsApp at ${address}`);
export const consentWording = (channel: Channel, address: string) => `${CONSENT_QUESTION} ${CONSENT_NOTE} [ ] ${consentLabel(channel, address)}`;

export type Consent = { id: number; user_id: string; channel: Channel; granted: number; address: string; wording: string; source: string; country: string; created_at: number };
/** Newest answer per channel. Null when consent can't be recorded yet (migration 0004 not run). */
export type ConsentState = Partial<Record<Channel, Consent>>;
