// TypeScript | file: scripts/fixtures.ts | runtime: Node.js 24+ | target: Windows/Linux.
import { randomUUID } from "node:crypto";
import type {
  Coupon,
  Listing,
  Observation,
  Verification,
} from "../src/domain/contracts.js";

export function demo_fixture(now = new Date()) {
  const listing: Listing = {
    id: "monitor-demo",
    marketplace: "shopee",
    external_id: "demo-product",
    variant_id: "23-8-fhd-144hz",
    seller_id: "demo-seller",
    title: "Monitor Gamer — demonstração",
    variant_description: "23,8 polegadas • Full HD • IPS • 144 Hz • Novo",
    image_url: "https://example.com/demo-monitor.jpg",
    affiliate_url: "https://shopee.com.br/demo-not-a-real-offer",
    affiliate_source: "official_portal",
    condition: "new",
  };
  const current: Observation = {
    id: randomUUID(),
    listing_id: listing.id,
    observed_at: now.toISOString(),
    source_url: "https://shopee.com.br/demo-not-a-real-offer",
    source: "manual",
    context: {
      country: "BR",
      postal_code: "01001000",
      payment: "pix",
      surface: "web",
      audience: "public",
    },
    price_cents: 59900,
    shipping_cents: 0,
    additional_tax_cents: 0,
    in_stock: true,
  };
  const history: Observation[] = Array.from({ length: 20 }, (_, index) => ({
    ...current,
    id: randomUUID(),
    observed_at: new Date(
      now.getTime() - (index + 1) * 86_400_000,
    ).toISOString(),
    price_cents: 75000,
  }));
  const coupon: Coupon = {
    id: "demo-coupon-v1",
    marketplace: "shopee",
    mechanism: { kind: "code", code: "EXEMPLO30" },
    source_url: current.source_url,
    starts_at: new Date(now.getTime() - 3600_000).toISOString(),
    expires_at: new Date(now.getTime() + 3600_000).toISOString(),
    rules_complete: true,
    eligible_listing_ids: [listing.id],
    payments: ["pix"],
    surfaces: ["web"],
    audience: "all",
    minimum_subtotal_cents: 50000,
    discount: { kind: "fixed", amount_cents: 3000 },
  };
  const verification: Verification = {
    id: randomUUID(),
    coupon_id: coupon.id,
    observation_id: current.id,
    checked_at: now.toISOString(),
    expires_at: new Date(now.getTime() + 120_000).toISOString(),
    method: "manual_checkout",
    source_url: current.source_url,
    confirmed_discount_cents: 3000,
  };
  return { listing, current, history, coupon, verification, now };
}
