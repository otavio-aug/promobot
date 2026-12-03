// TypeScript | file: src/db/schema.ts | runtime: Node.js 24+ | target: Windows/Linux.
import {
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type {
  Coupon,
  Listing,
  Observation,
  Verification,
} from "../domain/contracts.js";
import type { Evaluation } from "../domain/evaluate.js";

export const listings = pgTable(
  "listings",
  {
    id: text().primaryKey(),
    marketplace: text().notNull(),
    external_id: text().notNull(),
    variant_id: text().notNull(),
    seller_id: text().notNull(),
    data: jsonb().$type<Listing>().notNull(),
  },
  (table) => [
    uniqueIndex("listing_external_identity").on(
      table.marketplace,
      table.external_id,
      table.variant_id,
      table.seller_id,
    ),
  ],
);

export const observations = pgTable(
  "observations",
  {
    id: uuid().primaryKey(),
    listing_id: text()
      .notNull()
      .references(() => listings.id),
    observed_at: timestamp({ withTimezone: true, mode: "string" }).notNull(),
    context_key: text().notNull(),
    data: jsonb().$type<Observation>().notNull(),
  },
  (table) => [
    index("observation_history").on(
      table.listing_id,
      table.context_key,
      table.observed_at,
    ),
  ],
);

export const coupons = pgTable("coupons", {
  id: text().primaryKey(),
  data: jsonb().$type<Coupon>().notNull(),
});

export const verifications = pgTable("verifications", {
  id: uuid().primaryKey(),
  coupon_id: text()
    .notNull()
    .references(() => coupons.id),
  observation_id: uuid()
    .notNull()
    .references(() => observations.id),
  data: jsonb().$type<Verification>().notNull(),
});

export type OfferSnapshot = {
  listing: Listing;
  observation: Observation;
  coupon: Coupon | null;
  verification: Verification | null;
  evaluation: Evaluation;
};
export const offers = pgTable("offers", {
  id: uuid().primaryKey(),
  created_at: timestamp({ withTimezone: true, mode: "string" }).notNull(),
  snapshot: jsonb().$type<OfferSnapshot>().notNull(),
});
export const schema = {
  listings,
  observations,
  coupons,
  verifications,
  offers,
};
