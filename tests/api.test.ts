// TypeScript | file: tests/api.test.ts | runtime: Node.js 24+ | target: Windows/Linux.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build_app } from "../src/app.js";
import { open_database } from "../src/db/database.js";
import { demo_fixture } from "../scripts/fixtures.js";

const token = "test-private-token-with-at-least-32-characters";
const fixture = demo_fixture(new Date("2026-11-26T22:00:00.000Z"));
let instant = fixture.now;
const database = await open_database({ local_path: "memory://" });
const app = build_app({
  db: database.db,
  admin_token: token,
  clock: () => instant,
});
const post = (url: string, payload: unknown) =>
  app.inject({
    method: "POST",
    url,
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    payload: JSON.stringify(payload),
  });

beforeAll(async () => {
  await database.migrate();
  await database.migrate();
});
afterAll(async () => {
  await app.close();
  await database.close();
});

describe("authenticated persisted workflow", () => {
  it("exposes only liveness without authentication", async () => {
    expect((await app.inject("/health/live")).statusCode).toBe(200);
    expect((await app.inject("/health/ready")).statusCode).toBe(401);
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/v1/listings",
          payload: fixture.listing,
        })
      ).statusCode,
    ).toBe(401);
  });
  it("validates input and missing foreign keys", async () => {
    expect((await post("/v1/listings", { invalid: true })).statusCode).toBe(
      400,
    );
    expect((await post("/v1/observations", fixture.current)).statusCode).toBe(
      422,
    );
    const future = { ...fixture.current, observed_at: "2030-01-01T00:00:00Z" };
    expect((await post("/v1/observations", future)).statusCode).toBe(422);
  });
  it("imports records, preserves evidence, evaluates and renders all three channels", async () => {
    expect((await post("/v1/listings", fixture.listing)).statusCode).toBe(201);
    expect((await post("/v1/listings", fixture.listing)).statusCode).toBe(409);
    for (const observation of [...fixture.history, fixture.current])
      expect((await post("/v1/observations", observation)).statusCode).toBe(
        201,
      );
    expect((await post("/v1/coupons", fixture.coupon)).statusCode).toBe(201);
    expect(
      (await post("/v1/verifications", fixture.verification)).statusCode,
    ).toBe(201);
    const response = await post("/v1/offers/evaluate", {
      observation_id: fixture.current.id,
      coupon_id: fixture.coupon.id,
      verification_id: fixture.verification.id,
    });
    expect(response.statusCode).toBe(201);
    const offer = response.json();
    expect(offer.evaluation.eligible).toBe(true);
    expect(offer.evaluation.total_cents).toBe(56900);
    for (const channel of ["telegram", "discord", "whatsapp"]) {
      const preview = await post(`/v1/offers/${offer.id}/preview`, { channel });
      expect(preview.statusCode).toBe(200);
      expect(preview.json()).toMatchObject({ draft_only: true, channel });
      expect(preview.json().text).toContain("EXEMPLO30");
    }
    instant = new Date(instant.getTime() + 120_000);
    expect(
      (await post(`/v1/offers/${offer.id}/preview`, { channel: "telegram" }))
        .statusCode,
    ).toBe(409);
    const stored = await app.inject({
      url: `/v1/offers/${offer.id}`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(stored.json().evaluation.total_cents).toBe(56900);
  });
  it("persists rejected evaluations and refuses preview", async () => {
    const response = await post("/v1/offers/evaluate", {
      observation_id: fixture.current.id,
      coupon_id: fixture.coupon.id,
    });
    expect(response.json().evaluation.reasons).toContain("coupon_unverified");
    expect(
      (
        await post(`/v1/offers/${response.json().id}/preview`, {
          channel: "discord",
        })
      ).statusCode,
    ).toBe(422);
  });
});
