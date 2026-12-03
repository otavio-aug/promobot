// TypeScript | file: scripts/demo.ts | runtime: Node.js 24+ | target: Windows/Linux.
import { build_app } from "../src/app.js";
import { open_database } from "../src/db/database.js";
import { demo_fixture } from "./fixtures.js";

const database = await open_database({ local_path: "memory://" });
const token = "demo-token-isolated-in-memory-not-a-secret";
const fixture = demo_fixture();
const app = build_app({
  db: database.db,
  admin_token: token,
  clock: () => fixture.now,
});
async function post(path: string, payload: unknown) {
  const response = await app.inject({
    method: "POST",
    url: path,
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    payload: JSON.stringify(payload),
  });
  if (response.statusCode >= 400)
    throw new Error(`${path}: ${response.statusCode} ${response.body}`);
  return response.json();
}
try {
  await database.migrate();
  await post("/v1/listings", fixture.listing);
  for (const point of [...fixture.history, fixture.current])
    await post("/v1/observations", point);
  await post("/v1/coupons", fixture.coupon);
  await post("/v1/verifications", fixture.verification);
  const offer = await post("/v1/offers/evaluate", {
    observation_id: fixture.current.id,
    coupon_id: fixture.coupon.id,
    verification_id: fixture.verification.id,
  });
  console.log(
    "DEMONSTRAÇÃO SINTÉTICA — produto, imagem, preço, cupom e link não são uma oferta real. Nenhuma mensagem é enviada.\n",
  );
  console.log(
    JSON.stringify(
      { offer_id: offer.id, evaluation: offer.evaluation },
      null,
      2,
    ),
  );
  for (const channel of ["telegram", "discord", "whatsapp"]) {
    const preview = await post(`/v1/offers/${offer.id}/preview`, { channel });
    console.log(`\n${channel.toUpperCase()}\n${preview.text}`);
  }
} finally {
  await app.close();
  await database.close();
}
