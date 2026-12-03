// TypeScript | file: src/domain/evaluate.ts | runtime: Node.js 24+ | target: Windows/Linux.
import type {
  Coupon,
  Listing,
  Observation,
  PurchaseContext,
  Verification,
} from "./contracts.js";

export const policy = Object.freeze({
  version: "2026-11-26.1",
  history_days: 30,
  minimum_days: 14,
  minimum_savings_cents: 1000,
  minimum_savings_bps: 1000,
  freshness_ms: 120_000,
});

export function context_key(context: PurchaseContext): string {
  return JSON.stringify([
    context.country,
    context.postal_code,
    context.payment,
    context.surface,
    context.audience,
  ]);
}

export function discount_cents(coupon: Coupon, subtotal: number): number {
  const discount = coupon.discount;
  if (discount.kind === "fixed")
    return Math.min(subtotal, discount.amount_cents);
  // Round half up using integers; binary floating point never enters the calculation.
  const amount = Number(
    (BigInt(subtotal) * BigInt(discount.basis_points) + 5000n) / 10_000n,
  );
  return Math.min(subtotal, amount, discount.cap_cents ?? subtotal);
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]!
    : Math.floor((sorted[middle - 1]! + sorted[middle]! + 1) / 2);
}

export function historical_reference(
  current: Observation,
  history: Observation[],
  now: Date,
) {
  const today = now.toISOString().slice(0, 10);
  const cutoff = now.getTime() - policy.history_days * 86_400_000;
  const days = new Map<string, number[]>();
  let minimum: number | null = null;
  for (const point of history) {
    const at = Date.parse(point.observed_at);
    const day = new Date(at).toISOString().slice(0, 10);
    if (
      point.listing_id !== current.listing_id ||
      point.id === current.id ||
      at < cutoff ||
      at >= now.getTime() ||
      day === today ||
      !point.in_stock ||
      context_key(point.context) !== context_key(current.context)
    )
      continue;
    // Compare equal totals only. Unknown shipping or tax never becomes zero.
    if (point.shipping_cents === null || point.additional_tax_cents === null)
      continue;
    const total =
      point.price_cents + point.shipping_cents + point.additional_tax_cents;
    minimum = minimum === null ? total : Math.min(minimum, total);
    const values = days.get(day) ?? [];
    values.push(total);
    days.set(day, values);
  }
  const daily = [...days.values()].map(median);
  return {
    covered_days: days.size,
    median_cents: daily.length ? median(daily) : null,
    minimum_observed_total_cents: minimum,
    basis: "daily_median_total_before_coupon" as const,
  };
}

export function evaluate_offer(input: {
  listing: Listing;
  current: Observation;
  history: Observation[];
  coupon?: Coupon;
  verification?: Verification;
  now: Date;
}) {
  const { listing, current, history, coupon, verification, now } = input;
  const reasons: string[] = [];
  const at = now.getTime();
  const age = at - Date.parse(current.observed_at);
  if (current.listing_id !== listing.id) reasons.push("listing_mismatch");
  if (age < 0 || age >= policy.freshness_ms) reasons.push("stale_observation");
  if (!current.in_stock) reasons.push("out_of_stock");
  if (current.shipping_cents === null) reasons.push("shipping_unknown");
  if (current.additional_tax_cents === null) reasons.push("tax_unknown");
  let discount = 0;
  if (coupon) {
    if (!coupon.rules_complete) reasons.push("coupon_rules_incomplete");
    if (
      coupon.marketplace !== listing.marketplace ||
      !coupon.eligible_listing_ids.includes(listing.id)
    )
      reasons.push("coupon_scope_mismatch");
    if (
      at < Date.parse(coupon.starts_at) ||
      at >= Date.parse(coupon.expires_at)
    )
      reasons.push("coupon_inactive");
    if (
      !coupon.payments.includes(current.context.payment) &&
      !coupon.payments.includes("any")
    )
      reasons.push("coupon_payment_mismatch");
    if (!coupon.surfaces.includes(current.context.surface))
      reasons.push("coupon_surface_mismatch");
    if (
      coupon.audience !== "all" &&
      coupon.audience !== current.context.audience
    )
      reasons.push("coupon_audience_mismatch");
    if (current.price_cents < coupon.minimum_subtotal_cents)
      reasons.push("coupon_minimum_not_met");
    const expected = discount_cents(coupon, current.price_cents);
    if (
      !verification ||
      verification.coupon_id !== coupon.id ||
      verification.observation_id !== current.id ||
      Date.parse(verification.checked_at) < Date.parse(current.observed_at) ||
      Date.parse(verification.checked_at) > at ||
      at - Date.parse(verification.checked_at) >= policy.freshness_ms ||
      at >= Date.parse(verification.expires_at) ||
      verification.confirmed_discount_cents !== expected
    )
      reasons.push("coupon_unverified");
    if (!reasons.some((reason) => reason.startsWith("coupon_")))
      discount = expected;
  } else if (verification) reasons.push("unexpected_verification");

  const total =
    current.shipping_cents === null || current.additional_tax_cents === null
      ? null
      : current.price_cents -
        discount +
        current.shipping_cents +
        current.additional_tax_cents;
  const reference = historical_reference(current, history, now);
  if (reference.covered_days < policy.minimum_days)
    reasons.push("insufficient_history");
  const savings =
    total === null || reference.median_cents === null
      ? null
      : reference.median_cents - total;
  if (
    savings !== null &&
    reference.median_cents !== null &&
    (savings < policy.minimum_savings_cents ||
      BigInt(savings) * 10_000n <
        BigInt(reference.median_cents) * BigInt(policy.minimum_savings_bps))
  )
    reasons.push("insufficient_savings");
  return {
    eligible: reasons.length === 0,
    reasons,
    policy_version: policy.version,
    evaluated_at: now.toISOString(),
    expires_at: new Date(
      Math.min(
        Date.parse(current.observed_at) + policy.freshness_ms,
        coupon ? Date.parse(coupon.expires_at) : Infinity,
        verification
          ? Math.min(
              Date.parse(verification.expires_at),
              Date.parse(verification.checked_at) + policy.freshness_ms,
            )
          : Infinity,
      ),
    ).toISOString(),
    subtotal_cents: current.price_cents,
    discount_cents: discount,
    total_cents: total,
    savings_cents: savings,
    reference,
  };
}
export type Evaluation = ReturnType<typeof evaluate_offer>;
