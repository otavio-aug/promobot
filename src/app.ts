// TypeScript | file: src/app.ts | runtime: Node.js 24+ | target: Windows/Linux.
import { timingSafeEqual, randomUUID } from "node:crypto";
import Fastify from "fastify";
import { and, eq, gte, lt } from "drizzle-orm";
import { ZodError, z } from "zod";
import type { Database } from "./db/database.js";
import {
  coupons,
  listings,
  observations,
  offers,
  verifications,
} from "./db/schema.js";
import {
  channel_schema,
  coupon_schema,
  evaluate_schema,
  listing_schema,
  observation_schema,
  verification_schema,
} from "./domain/contracts.js";
import { context_key, evaluate_offer, policy } from "./domain/evaluate.js";
import { render_post } from "./domain/render.js";

class HttpError extends Error {
  constructor(
    public statusCode: number,
    message: string,
  ) {
    super(message);
  }
}
const offer_id_schema = z.strictObject({ id: z.uuid() });

export function build_app(options: {
  db: Database;
  admin_token: string;
  clock?: () => Date;
  logger?: boolean;
}) {
  if (options.admin_token.length < 32)
    throw new Error("ADMIN_TOKEN must have at least 32 characters");
  const { db } = options;
  const clock = options.clock ?? (() => new Date());
  const app = Fastify({
    logger: options.logger
      ? {
          redact: ["req.headers.authorization", "req.headers.cookie"],
          level: "info",
        }
      : false,
    bodyLimit: 64 * 1024,
    requestTimeout: 15_000,
    ajv: { customOptions: { removeAdditional: false } },
  });
  const expected = Buffer.from(`Bearer ${options.admin_token}`);
  app.addHook("onRequest", async (request, reply) => {
    reply.header("cache-control", "no-store");
    if (request.routeOptions.url === "/health/live") return;
    const supplied = Buffer.from(request.headers.authorization ?? "");
    if (
      supplied.length !== expected.length ||
      !timingSafeEqual(supplied, expected)
    )
      throw new HttpError(401, "Unauthorized");
  });
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ZodError)
      return reply.code(400).send({
        error: "invalid_request",
        issues: error.issues.map(({ path, message }) => ({ path, message })),
      });
    const cause = (error as { cause?: { code?: string } }).cause;
    const code = (error as { code?: string }).code ?? cause?.code;
    if (code === "23505")
      return reply.code(409).send({
        error: "immutable_record_conflict",
        message:
          "Identifier already exists. Import a new revision instead of replacing evidence.",
      });
    if (code === "23503")
      return reply.code(422).send({ error: "referenced_record_missing" });
    const status =
      error instanceof HttpError
        ? error.statusCode
        : ((error as { statusCode?: number }).statusCode ?? 500);
    if (status >= 500) request.log.error({ err: error }, "Request failed");
    return reply.code(status).send({
      error:
        status >= 500
          ? "internal_error"
          : error instanceof Error
            ? error.message
            : "request_failed",
    });
  });

  app.get("/health/live", async () => ({
    status: "ok",
    service: "ofertas",
    version: "0.1.0",
  }));
  app.get("/health/ready", async () => {
    await db.select({ id: offers.id }).from(offers).limit(1);
    return { status: "ready" };
  });

  app.post("/v1/listings", async (request, reply) => {
    const listing = listing_schema.parse(request.body);
    await db.insert(listings).values({
      id: listing.id,
      marketplace: listing.marketplace,
      external_id: listing.external_id,
      variant_id: listing.variant_id,
      seller_id: listing.seller_id,
      data: listing,
    });
    return reply.code(201).send(listing);
  });
  app.post("/v1/observations", async (request, reply) => {
    const point = observation_schema.parse(request.body);
    if (Date.parse(point.observed_at) > clock().getTime())
      throw new HttpError(422, "Observation cannot be in the future");
    await db.insert(observations).values({
      id: point.id,
      listing_id: point.listing_id,
      observed_at: point.observed_at,
      context_key: context_key(point.context),
      data: point,
    });
    return reply.code(201).send(point);
  });
  app.post("/v1/coupons", async (request, reply) => {
    const coupon = coupon_schema.parse(request.body);
    await db.insert(coupons).values({ id: coupon.id, data: coupon });
    return reply.code(201).send(coupon);
  });
  app.post("/v1/verifications", async (request, reply) => {
    const verification = verification_schema.parse(request.body);
    if (Date.parse(verification.checked_at) > clock().getTime())
      throw new HttpError(422, "Verification cannot be in the future");
    await db.insert(verifications).values({
      id: verification.id,
      coupon_id: verification.coupon_id,
      observation_id: verification.observation_id,
      data: verification,
    });
    return reply.code(201).send(verification);
  });
  app.post("/v1/offers/evaluate", async (request, reply) => {
    const body = evaluate_schema.parse(request.body);
    const now = clock();
    const [point_row] = await db
      .select()
      .from(observations)
      .where(eq(observations.id, body.observation_id));
    if (!point_row) throw new HttpError(404, "Observation not found");
    const [listing_row] = await db
      .select()
      .from(listings)
      .where(eq(listings.id, point_row.listing_id));
    if (!listing_row) throw new HttpError(404, "Listing not found");
    const [coupon_row] = body.coupon_id
      ? await db.select().from(coupons).where(eq(coupons.id, body.coupon_id))
      : [];
    if (body.coupon_id && !coupon_row)
      throw new HttpError(404, "Coupon not found");
    const [verification_row] = body.verification_id
      ? await db
          .select()
          .from(verifications)
          .where(eq(verifications.id, body.verification_id))
      : [];
    if (body.verification_id && !verification_row)
      throw new HttpError(404, "Verification not found");
    const history = await db
      .select({ data: observations.data })
      .from(observations)
      .where(
        and(
          eq(observations.listing_id, point_row.listing_id),
          eq(observations.context_key, point_row.context_key),
          gte(
            observations.observed_at,
            new Date(
              now.getTime() - policy.history_days * 86_400_000,
            ).toISOString(),
          ),
          lt(observations.observed_at, now.toISOString()),
        ),
      );
    const evaluation = evaluate_offer({
      listing: listing_row.data,
      current: point_row.data,
      history: history.map((row) => row.data),
      ...(coupon_row ? { coupon: coupon_row.data } : {}),
      ...(verification_row ? { verification: verification_row.data } : {}),
      now,
    });
    const id = randomUUID();
    const snapshot = {
      listing: listing_row.data,
      observation: point_row.data,
      coupon: coupon_row?.data ?? null,
      verification: verification_row?.data ?? null,
      evaluation,
    };
    await db
      .insert(offers)
      .values({ id, created_at: now.toISOString(), snapshot });
    return reply.code(201).send({ id, ...snapshot });
  });
  app.get("/v1/offers/:id", async (request) => {
    const { id } = offer_id_schema.parse(request.params);
    const [row] = await db.select().from(offers).where(eq(offers.id, id));
    if (!row) throw new HttpError(404, "Offer not found");
    return { id: row.id, ...row.snapshot };
  });
  app.post("/v1/offers/:id/preview", async (request) => {
    const { id } = offer_id_schema.parse(request.params);
    const { channel } = z
      .strictObject({ channel: channel_schema })
      .parse(request.body);
    const [row] = await db.select().from(offers).where(eq(offers.id, id));
    if (!row) throw new HttpError(404, "Offer not found");
    const { listing, observation, coupon, evaluation } = row.snapshot;
    if (!evaluation.eligible)
      throw new HttpError(422, "Offer failed eligibility checks");
    if (clock().getTime() >= Date.parse(evaluation.expires_at))
      throw new HttpError(
        409,
        "Offer expired; import a fresh observation and evaluate again",
      );
    return {
      offer_id: id,
      draft_only: true,
      ...render_post({
        channel,
        listing,
        observation,
        evaluation,
        ...(coupon ? { coupon } : {}),
      }),
    };
  });
  return app;
}
