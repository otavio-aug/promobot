// TypeScript | file: src/config.ts | runtime: Node.js 24+ | target: Windows/Linux.
import { z } from "zod";

export function read_config(env: NodeJS.ProcessEnv = process.env) {
  const config = z
    .object({
      ADMIN_TOKEN: z
        .string()
        .min(32)
        .refine(
          (value) => !value.startsWith("replace-"),
          "Generate a private ADMIN_TOKEN",
        ),
      HOST: z.string().default("127.0.0.1"),
      PORT: z.coerce.number().int().min(1).max(65535).default(3000),
      DATABASE_URL: z.string().url().optional(),
      LOCAL_DATABASE_PATH: z.string().min(1).default(".local/database"),
    })
    .parse(env);
  if (env.NODE_ENV === "production" && !config.DATABASE_URL)
    throw new Error(
      "Production requires DATABASE_URL; PGlite is for single-process local development",
    );
  return config;
}
