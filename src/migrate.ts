// TypeScript | file: src/migrate.ts | runtime: Node.js 24+ | target: Windows/Linux.
import { read_config } from "./config.js";
import { open_database } from "./db/database.js";

const config = read_config();
const handle = await open_database({
  ...(config.DATABASE_URL ? { url: config.DATABASE_URL } : {}),
  local_path: config.LOCAL_DATABASE_PATH,
});
try {
  await handle.migrate();
  console.log(`Migrations applied (${handle.kind}).`);
} finally {
  await handle.close();
}
