// TypeScript | file: src/db/database.ts | runtime: Node.js 24+ | target: Windows/Linux.
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle as local_drizzle } from "drizzle-orm/pglite";
import { migrate as local_migrate } from "drizzle-orm/pglite/migrator";
import { drizzle as pg_drizzle } from "drizzle-orm/node-postgres";
import { migrate as pg_migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import { schema } from "./schema.js";

export async function open_database(
  options: { url?: string; local_path?: string } = {},
) {
  if (options.url) {
    const pool = new pg.Pool({
      connectionString: options.url,
      max: 10,
      connectionTimeoutMillis: 5000,
      statement_timeout: 10_000,
    });
    const db = pg_drizzle(pool, { schema });
    return {
      db,
      kind: "postgres" as const,
      migrate: () => pg_migrate(db, { migrationsFolder: resolve("drizzle") }),
      close: () => pool.end(),
    };
  }
  const path = options.local_path ?? ".local/database";
  if (path !== "memory://") await mkdir(resolve(path), { recursive: true });
  const client = new PGlite(path);
  await client.waitReady;
  const db = local_drizzle(client, { schema });
  return {
    db,
    kind: "pglite" as const,
    migrate: () => local_migrate(db, { migrationsFolder: resolve("drizzle") }),
    close: () => client.close(),
  };
}
export type DatabaseHandle = Awaited<ReturnType<typeof open_database>>;
export type Database = DatabaseHandle["db"];
