// Finds refunds made in the Razorpay dashboard and applies them. Runs every hour, when an admin asks,
// and straight away if the Razorpay webhook also sends "refund.processed".
import type { Bindings } from "./env";
import { INCLUDED_YEAR } from "./alert-rules";
import { listRefunds, type RazorpayRefund } from "./razorpay";

const DAYS = 45;

export type RefundResult = { found: number; paused: number };

type Paid = { kind: "order" | "keep" | "whatsapp"; order_id: string; tag_id: string | null; amount: number; currency: string; inr: number; unit: number };

/** The sticker payment a refund belongs to. Null for other products (MoneyFlow, playbook …). */
const paidFor = async (db: D1Database, paymentId: string): Promise<Paid | null> => {
  const order = await db
    .prepare("SELECT id, amount, currency, quantity, COALESCE(amount_inr, CASE WHEN currency = 'INR' THEN amount ELSE 0 END) AS inr FROM orders WHERE payment_id = ?")
    .bind(paymentId)
    .first<{ id: string; amount: number; currency: string; quantity: number; inr: number }>();
  if (order) return { kind: "order", order_id: order.id, tag_id: null, amount: order.amount, currency: order.currency, inr: order.inr, unit: Math.round(order.amount / order.quantity) };
  const keep = await db
    .prepare("SELECT tag_id, order_id, amount, currency, COALESCE(amount_inr, CASE WHEN currency = 'INR' THEN amount ELSE 0 END) AS inr FROM tag_payments WHERE payment_id = ? AND paid_at IS NOT NULL")
    .bind(paymentId)
    .first<{ tag_id: string; order_id: string; amount: number; currency: string; inr: number }>();
  if (!keep) {
    const year = await db
      .prepare("SELECT tag_id, order_id, amount, currency, COALESCE(amount_inr, CASE WHEN currency = 'INR' THEN amount ELSE 0 END) AS inr FROM whatsapp_payments WHERE payment_id = ? AND paid_at IS NOT NULL")
      .bind(paymentId)
      .first<{ tag_id: string; order_id: string; amount: number; currency: string; inr: number }>()
      .catch((error) => { if (/no such table/i.test(String(error))) return null; throw error; });
    return year && { kind: "whatsapp", ...year, unit: year.amount };
  }
  return keep ? { kind: "keep", order_id: keep.order_id, tag_id: keep.tag_id, amount: keep.amount, currency: keep.currency, inr: keep.inr, unit: keep.amount } : null;
};

/**
 * Applies refunds we haven't seen. Everything for one refund is saved together, and every step checks
 * the refund isn't recorded yet, so running this twice, or after the customer has paid again, changes nothing.
 */
export const applyRefunds = async (db: D1Database, refunds: RazorpayRefund[]): Promise<RefundResult> => {
  const result = { found: 0, paused: 0 };
  // Only when the money has really gone back, so nobody loses a sticker over a refund that then fails.
  const done = refunds.filter((r) => r.status === "processed").sort((a, b) => a.created_at - b.created_at);
  if (!done.length) return result;
  const known = new Set(
    (await db.prepare("SELECT id FROM refunds WHERE id IN (SELECT value FROM json_each(?))").bind(JSON.stringify(done.map((r) => r.id))).all<{ id: string }>()).results.map((r) => r.id)
  );
  for (const r of done) {
    if (known.has(r.id)) continue;
    const paid = await paidFor(db, r.payment_id);
    if (!paid || r.currency !== paid.currency) continue;
    const before = (await db.prepare("SELECT COALESCE(SUM(amount), 0) AS n FROM refunds WHERE payment_id = ?").bind(r.payment_id).first<{ n: number }>())!.n;
    const full = before + r.amount >= paid.amount;
    const inr = Math.round((paid.inr * r.amount) / paid.amount);
    const at = r.created_at * 1000;
    const isNew = "NOT EXISTS (SELECT 1 FROM refunds WHERE id = ?1)";
    const steps: D1PreparedStatement[] = [];
    if (paid.kind === "order") {
      steps.push(db.prepare(`UPDATE orders SET refunded_inr = refunded_inr + ?2 WHERE id = ?3 AND ${isNew}`).bind(r.id, inr, paid.order_id));
      if (full) {
        // To use one of these again, its owner pays what one sticker cost in that order.
        steps.push(
          db.prepare(`UPDATE tags SET refunded_at = ?2, paid_at = NULL, keep_price = ?3, keep_currency = ?4, updated_at = ?2 WHERE order_id = ?5 AND paid_at IS NULL AND ${isNew}`).bind(r.id, at, paid.unit, paid.currency, paid.order_id)
        );
      }
    } else if (paid.kind === "whatsapp") {
      // The sticker isn't touched. A full refund takes back the year it paid for.
      if (full) steps.push(db.prepare(`UPDATE alert_settings SET whatsapp_until = whatsapp_until - ?2 WHERE tag_id = ?3 AND ${isNew}`).bind(r.id, INCLUDED_YEAR, paid.tag_id));
      steps.push(db.prepare(`UPDATE whatsapp_payments SET refunded_inr = refunded_inr + ?2 WHERE payment_id = ?3 AND ${isNew}`).bind(r.id, inr, r.payment_id));
    } else if (full) {
      steps.push(
        db.prepare(`UPDATE tags SET refunded_at = ?2, paid_at = NULL, updated_at = ?2 WHERE id = ?3 AND ${isNew}`).bind(r.id, at, paid.tag_id),
        // Frees the sticker for a new payment. The old one stays on record in refunds.
        db.prepare(`DELETE FROM tag_payments WHERE tag_id = ?2 AND payment_id = ?3 AND ${isNew}`).bind(r.id, paid.tag_id, r.payment_id)
      );
    } else {
      steps.push(db.prepare(`UPDATE tag_payments SET refunded_inr = refunded_inr + ?2 WHERE payment_id = ?3 AND ${isNew}`).bind(r.id, inr, r.payment_id));
    }
    steps.push(
      db
        .prepare("INSERT OR IGNORE INTO refunds (id, payment_id, order_id, tag_id, amount, currency, amount_inr, full, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(r.id, r.payment_id, paid.order_id, paid.tag_id, r.amount, r.currency, inr, full ? 1 : 0, at)
    );
    const saved = await db.batch(steps);
    if (saved[saved.length - 1].meta.changes) {
      result.found++;
      if (full && paid.kind !== "whatsapp") result.paused += paid.kind === "order" ? saved[1].meta.changes : saved[0].meta.changes;
    }
  }
  return result;
};

export const checkRefunds = async (env: Bindings) => {
  const since = Math.floor(Date.now() / 1000) - DAYS * 86_400;
  const local = env.ALLOW_DEV_LOGIN === "true" ? env.RAZORPAY_API_BASE : undefined; // set only on a developer's machine
  return applyRefunds(env.DB, await listRefunds(since, { keyId: env.RAZORPAY_KEY_ID, keySecret: env.RAZORPAY_KEY_SECRET, apiBase: local }));
};
