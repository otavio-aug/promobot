// TypeScript | file: tests/domain.test.ts | runtime: Node.js 24+ | target: Windows/Linux.
import { describe, expect, it } from "vitest";
import { demo_fixture } from "../scripts/fixtures.js";
import {
  discount_cents,
  evaluate_offer,
  historical_reference,
} from "../src/domain/evaluate.js";
import {
  coupon_schema,
  listing_schema,
  observation_schema,
} from "../src/domain/contracts.js";
import { render_post } from "../src/domain/render.js";

const instant = new Date("2026-11-26T22:00:00.000Z");
const fixture = () => demo_fixture(instant);

describe("offer evaluation", () => {
  it("calculates the exact verified final price and reference", () => {
    const result = evaluate_offer(fixture());
    expect(result.eligible).toBe(true);
    expect(result.total_cents).toBe(56900);
    expect(result.discount_cents).toBe(3000);
    expect(result.reference).toMatchObject({
      covered_days: 20,
      median_cents: 75000,
    });
  });
  it.each(["shipping_cents", "additional_tax_cents"] as const)(
    "never treats unknown %s as zero",
    (field) => {
      const data = fixture();
      data.current[field] = null;
      const result = evaluate_offer(data);
      expect(result.eligible).toBe(false);
      expect(result.total_cents).toBeNull();
    },
  );
  it("does not count frequent checks as distinct historical days", () => {
    const data = fixture();
    data.history = Array.from({ length: 100 }, () => ({
      ...data.history[0]!,
      id: crypto.randomUUID(),
    }));
    expect(evaluate_offer(data).reasons).toContain("insufficient_history");
  });
  it("ignores history from a different purchase context", () => {
    const data = fixture();
    data.history = data.history.map((point) => ({
      ...point,
      context: { ...point.context, payment: "credit_card" },
    }));
    expect(
      historical_reference(data.current, data.history, instant).covered_days,
    ).toBe(0);
  });
  it("excludes future points, current day and other listings", () => {
    const data = fixture();
    const invalid = [
      { ...data.current, id: crypto.randomUUID() },
      { ...data.history[0]!, listing_id: "another-variant" },
      { ...data.current, observed_at: "2026-11-27T00:00:00Z" },
    ];
    expect(
      historical_reference(data.current, invalid, instant).covered_days,
    ).toBe(0);
  });
  it.each([
    "coupon_rules_incomplete",
    "coupon_minimum_not_met",
    "coupon_audience_mismatch",
    "coupon_scope_mismatch",
    "coupon_inactive",
    "coupon_unverified",
  ])("blocks %s", (reason) => {
    const data = fixture();
    if (reason === "coupon_rules_incomplete")
      data.coupon.rules_complete = false;
    if (reason === "coupon_minimum_not_met")
      data.coupon.minimum_subtotal_cents = 60000;
    if (reason === "coupon_audience_mismatch")
      data.coupon.audience = "new_customer";
    if (reason === "coupon_scope_mismatch")
      data.coupon.eligible_listing_ids = ["another"];
    if (reason === "coupon_inactive")
      data.coupon.expires_at = instant.toISOString();
    if (reason === "coupon_unverified")
      data.verification.observation_id = crypto.randomUUID();
    const result = evaluate_offer(data);
    expect(result.reasons).toContain(reason);
    expect(result.discount_cents).toBe(0);
    expect(result.eligible).toBe(false);
  });
  it("does not accept evidence for a different amount", () => {
    const data = fixture();
    data.verification.confirmed_discount_cents = 4000;
    expect(evaluate_offer(data).reasons).toContain("coupon_unverified");
  });
  it("rejects stale observations and unavailable products", () => {
    const data = fixture();
    data.current.observed_at = new Date(
      instant.getTime() - 120001,
    ).toISOString();
    data.current.in_stock = false;
    expect(evaluate_offer(data).reasons).toEqual(
      expect.arrayContaining(["stale_observation", "out_of_stock"]),
    );
  });
  it("requires both an absolute saving and a percentage saving", () => {
    const data = fixture();
    data.history = data.history.map((point) => ({
      ...point,
      price_cents: 57000,
    }));
    expect(evaluate_offer(data).reasons).toContain("insufficient_savings");
  });
  it("rounds percentage half up and applies the cap", () => {
    const { coupon } = fixture();
    expect(
      discount_cents(
        {
          ...coupon,
          discount: { kind: "percent", basis_points: 5000, cap_cents: null },
        },
        101,
      ),
    ).toBe(51);
    expect(
      discount_cents(
        {
          ...coupon,
          discount: { kind: "percent", basis_points: 2000, cap_cents: 3000 },
        },
        59900,
      ),
    ).toBe(3000);
    expect(discount_cents(coupon, 100)).toBe(100);
  });
});

describe("post rendering", () => {
  it.each(["code", "activation", "automatic"] as const)(
    "renders the %s mechanism correctly",
    (kind) => {
      const data = fixture();
      data.coupon.mechanism =
        kind === "code" ? { kind, code: "EXEMPLO30" } : { kind };
      const post = render_post({
        ...data,
        observation: data.current,
        evaluation: evaluate_offer(data),
        channel: "telegram",
      });
      const expected = {
        code: "Cupom: EXEMPLO30",
        activation: "Ative o cupom disponível no anúncio",
        automatic: "Desconto automático no carrinho",
      };
      expect(post.text).toContain(expected[kind]);
      expect(post.text).toContain("569,00");
      expect(post.text).toContain(data.listing.affiliate_url);
      expect(post.text).toContain("#publicidade");
    },
  );
  it("escapes HTML without turning titles into executable markup", () => {
    const data = fixture();
    data.listing.title = "<b>Monitor & desconto</b>";
    const post = render_post({
      ...data,
      observation: data.current,
      evaluation: evaluate_offer(data),
      channel: "telegram",
    });
    expect(JSON.stringify(post.payload)).toContain(
      "&lt;b&gt;Monitor &amp; desconto&lt;/b&gt;",
    );
  });
  it("prevents Discord mass mentions", () => {
    const data = fixture();
    data.listing.variant_description = "@everyone **desconto**";
    const post = render_post({
      ...data,
      observation: data.current,
      evaluation: evaluate_offer(data),
      channel: "discord",
    });
    expect(post.payload).toMatchObject({ allowed_mentions: { parse: [] } });
    expect(JSON.stringify(post.payload)).not.toContain("@everyone");
  });
  it("does not render ineligible offers", () => {
    const data = fixture();
    data.current.in_stock = false;
    expect(() =>
      render_post({
        ...data,
        observation: data.current,
        evaluation: evaluate_offer(data),
        channel: "telegram",
      }),
    ).toThrow();
  });
  it("splits long Telegram and WhatsApp captions without losing the affiliate link", () => {
    const data = fixture();
    data.listing.title = "M".repeat(300);
    data.listing.variant_description = "V".repeat(300);
    data.listing.affiliate_url = `https://shopee.com.br/${"a".repeat(1800)}`;
    const evaluation = evaluate_offer(data);
    const telegram = render_post({
      ...data,
      observation: data.current,
      evaluation,
      channel: "telegram",
    });
    expect(telegram.channel).toBe("telegram");
    expect(telegram.follow_up).not.toBeNull();
    const payload = telegram.payload as { caption: string };
    expect(Array.from(payload.caption).length).toBeLessThanOrEqual(1024);
    expect(JSON.stringify(telegram.follow_up)).toContain(
      data.listing.affiliate_url,
    );
    expect(Array.from(telegram.text).length).toBeLessThanOrEqual(4096);
    const whatsapp = render_post({
      ...data,
      observation: data.current,
      evaluation,
      channel: "whatsapp",
    });
    expect(whatsapp.follow_up).not.toBeNull();
    expect(JSON.stringify(whatsapp.follow_up)).toContain(
      data.listing.affiliate_url,
    );
  });
  it("keeps Discord fields bounded even with punctuation-heavy input", () => {
    const data = fixture();
    data.listing.title = "*".repeat(300);
    data.listing.variant_description = "*".repeat(300);
    data.listing.affiliate_url = `https://shopee.com.br/${"a".repeat(1800)}`;
    const post = render_post({
      ...data,
      observation: data.current,
      evaluation: evaluate_offer(data),
      channel: "discord",
    });
    const payload = post.payload as {
      embeds: { title: string; description: string; url: string }[];
    };
    expect(Array.from(payload.embeds[0]!.title).length).toBeLessThanOrEqual(
      256,
    );
    expect(
      Array.from(payload.embeds[0]!.description).length,
    ).toBeLessThanOrEqual(4096);
    expect(payload.embeds[0]!.url).toBe(data.listing.affiliate_url);
  });
});

describe("boundary validation", () => {
  it("rejects extra fields, fractional money and invalid timestamps", () => {
    const data = fixture();
    expect(
      observation_schema.safeParse({ ...data.current, price_cents: 1.1 })
        .success,
    ).toBe(false);
    expect(
      observation_schema.safeParse({
        ...data.current,
        observed_at: "yesterday",
      }).success,
    ).toBe(false);
    expect(
      listing_schema.safeParse({ ...data.listing, arbitrary: "value" }).success,
    ).toBe(false);
    expect(
      coupon_schema.safeParse({
        ...data.coupon,
        expires_at: data.coupon.starts_at,
      }).success,
    ).toBe(false);
  });
  it("rejects unsafe links and invisible control characters", () => {
    const data = fixture();
    expect(
      listing_schema.safeParse({
        ...data.listing,
        affiliate_url: "javascript:alert(1)",
      }).success,
    ).toBe(false);
    expect(
      listing_schema.safeParse({
        ...data.listing,
        affiliate_url: "https://secret@example.com/",
      }).success,
    ).toBe(false);
    expect(
      listing_schema.safeParse({ ...data.listing, title: "Monitor\nFREE" })
        .success,
    ).toBe(false);
  });
});
