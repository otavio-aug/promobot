// TypeScript | file: src/server.ts | runtime: Node.js 24+ | target: Windows/Linux.
import { build_app } from "./app.js";
import { read_config } from "./config.js";
import { open_database } from "./db/database.js";

const config = read_config();
const database = await open_database({
  ...(config.DATABASE_URL ? { url: config.DATABASE_URL } : {}),
  local_path: config.LOCAL_DATABASE_PATH,
});
const app = build_app({
  db: database.db,
  admin_token: config.ADMIN_TOKEN,
  logger: true,
});
app.addHook("onClose", async () => database.close());
let closing = false;
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.on(signal, () => {
    if (closing) return;
    closing = true;
    void app.close().catch((error: unknown) => {
      console.error(error);
      process.exitCode = 1;
    });
  });
try {
  await app.listen({ host: config.HOST, port: config.PORT });
} catch (error) {
  app.log.error(error);
  await app.close();
  process.exitCode = 1;
}
