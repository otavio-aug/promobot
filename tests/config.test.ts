// TypeScript | file: tests/config.test.ts | runtime: Node.js 24+ | target: Windows/Linux.
import { describe, expect, it } from "vitest";
import { read_config } from "../src/config.js";

describe("runtime configuration", () => {
  it("requires a private token and defaults to loopback", () => {
    expect(() => read_config({})).toThrow();
    expect(() =>
      read_config({
        ADMIN_TOKEN: "replace-with-a-random-token-of-at-least-32-characters",
      }),
    ).toThrow();
    expect(read_config({ ADMIN_TOKEN: "a".repeat(64) }).HOST).toBe("127.0.0.1");
  });
  it("refuses embedded local storage in production", () => {
    expect(() =>
      read_config({ ADMIN_TOKEN: "a".repeat(64), NODE_ENV: "production" }),
    ).toThrow("DATABASE_URL");
  });
});
