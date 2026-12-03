// TypeScript | file: drizzle.config.ts | runtime: Node.js 24+ | target: Windows/Linux.
import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  out: "./drizzle",
});
