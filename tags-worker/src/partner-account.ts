import type { BatchStats } from "./admin-db";

export type PartnerPaid = { in: number; out: number };
export type PartnerAccount = ReturnType<typeof partnerAccount>;

/**
 * A partner's whole account. The admin and the partner both see the result of this one function,
 * so they can never be shown different figures.
 */
export const partnerAccount = (batches: BatchStats[], paid: PartnerPaid) => {
  const sum = (list: BatchStats[], f: (b: BatchStats) => number) => list.reduce((n, b) => n + f(b), 0);
  const free = batches.filter((b) => b.channel === "free");
  const now = batches.filter((b) => b.channel === "shop_paid");
  const later = batches.filter((b) => b.channel === "shop");
  const commission = sum(free, (b) => b.commission_earned);
  const received = sum(batches, (b) => b.received) + paid.in;
  const owed = { later: sum(later, (b) => b.earned), now: sum(now, (b) => b.earned) };
  return {
    given: sum(batches, (b) => b.quantity),
    activated: sum(batches, (b) => b.activated),
    left: sum(batches, (b) => b.quantity - b.activated - b.blocked),
    off: sum(batches, (b) => b.blocked),
    hasFree: free.some((b) => b.quantity > 0),
    kept: sum(free, (b) => b.kept),
    soldLater: sum(later, (b) => b.counted),
    takenNow: sum(now, (b) => b.quantity),
    owed,
    commission,
    received,
    paidOut: paid.out,
    /** What the partner has made: their share of each activated sticker, plus commission. */
    earned: commission + sum([...now, ...later], (b) => b.activated * (b.customer_price - b.my_price)),
    /** Above zero: they owe us. Below zero: we owe them. */
    balance: owed.later + owed.now - commission - received + paid.out,
  };
};
