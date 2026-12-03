// TypeScript | file: src/domain/contracts.ts | runtime: Node.js 24+ | target: Windows/Linux.
import { z } from "zod";

export const money_schema = z.number().int().min(0).max(1_000_000_000);
const identifier = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/);
const text = z
  .string()
  .trim()
  .min(1)
  .max(300)
  .refine(
    (value) => !/[\p{Cc}\p{Cf}]/u.test(value),
    "Control characters are not allowed",
  );
export const https_url_schema = z
  .url()
  .max(2048)
  .refine((value) => {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  }, "Expected an HTTPS URL without credentials");
export const date_schema = z.iso.datetime({ offset: true });

export const context_schema = z.strictObject({
  country: z.literal("BR"),
  postal_code: z
    .string()
    .regex(/^\d{8}$/)
    .nullable(),
  payment: z.enum(["pix", "credit_card", "any"]),
  surface: z.enum(["web", "app"]),
  audience: z.enum(["public", "new_customer", "member"]),
});
export type PurchaseContext = z.infer<typeof context_schema>;

export const listing_schema = z.strictObject({
  id: identifier,
  marketplace: z.enum(["shopee", "mercadolivre", "aliexpress"]),
  external_id: identifier,
  variant_id: identifier,
  seller_id: identifier,
  title: text,
  variant_description: text,
  image_url: https_url_schema,
  affiliate_url: https_url_schema,
  affiliate_source: z.enum(["official_api", "official_portal"]),
  condition: z.enum(["new", "used", "refurbished"]),
});
export type Listing = z.infer<typeof listing_schema>;

export const observation_schema = z
  .strictObject({
    id: z.uuid(),
    listing_id: identifier,
    observed_at: date_schema,
    source_url: https_url_schema,
    source: z.enum(["manual", "official_api", "authorized_feed"]),
    context: context_schema,
    price_cents: money_schema,
    shipping_cents: money_schema.nullable(),
    additional_tax_cents: money_schema.nullable(),
    in_stock: z.boolean(),
  })
  .refine((value) => value.price_cents > 0, {
    path: ["price_cents"],
    message: "Product price must be positive",
  });
export type Observation = z.infer<typeof observation_schema>;

const discount_schema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("fixed"),
    amount_cents: money_schema.refine((value) => value > 0),
  }),
  z.strictObject({
    kind: z.literal("percent"),
    basis_points: z.number().int().min(1).max(10_000),
    cap_cents: money_schema.nullable(),
  }),
]);
const mechanism_schema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("code"),
    code: z.string().regex(/^[A-Za-z0-9_-]{1,60}$/),
  }),
  z.strictObject({ kind: z.literal("activation") }),
  z.strictObject({ kind: z.literal("automatic") }),
]);
export const coupon_schema = z
  .strictObject({
    id: identifier,
    marketplace: listing_schema.shape.marketplace,
    mechanism: mechanism_schema,
    source_url: https_url_schema,
    starts_at: date_schema,
    expires_at: date_schema,
    rules_complete: z.boolean(),
    eligible_listing_ids: z.array(identifier).min(1).max(1000),
    payments: z.array(context_schema.shape.payment).min(1).max(3),
    surfaces: z.array(context_schema.shape.surface).min(1).max(2),
    audience: z.enum(["all", "new_customer", "member"]),
    minimum_subtotal_cents: money_schema,
    discount: discount_schema,
  })
  .refine(
    (value) => Date.parse(value.expires_at) > Date.parse(value.starts_at),
    "Expiration must follow start",
  );
export type Coupon = z.infer<typeof coupon_schema>;

export const verification_schema = z
  .strictObject({
    id: z.uuid(),
    coupon_id: identifier,
    observation_id: z.uuid(),
    checked_at: date_schema,
    expires_at: date_schema,
    method: z.enum(["manual_checkout", "official_api"]),
    source_url: https_url_schema,
    confirmed_discount_cents: money_schema,
  })
  .refine(
    (value) => Date.parse(value.expires_at) > Date.parse(value.checked_at),
    "Expiration must follow verification",
  );
export type Verification = z.infer<typeof verification_schema>;

export const evaluate_schema = z
  .strictObject({
    observation_id: z.uuid(),
    coupon_id: identifier.optional(),
    verification_id: z.uuid().optional(),
  })
  .refine(
    (value) => !value.verification_id || value.coupon_id,
    "Verification requires a coupon",
  );
export type EvaluationRequest = z.infer<typeof evaluate_schema>;
export const channel_schema = z.enum(["telegram", "discord", "whatsapp"]);
export type Channel = z.infer<typeof channel_schema>;
