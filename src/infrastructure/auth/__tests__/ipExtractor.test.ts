import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const mockEnv = vi.hoisted(() => ({ TRUST_PROXY: false }));

vi.mock("@/infrastructure/config/env", () => ({ env: mockEnv }));
vi.mock("next/headers", () => ({
  headers: async () =>
    new Headers({ "x-real-ip": "203.0.113.1", "x-forwarded-for": "6.6.6.6" }),
}));

import { getClientIP } from "../ipExtractor";

describe("getClientIP", () => {
  beforeEach(() => {
    mockEnv.TRUST_PROXY = false;
    vi.stubEnv("VERCEL", "");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("ignores client-supplied headers when no proxy is trusted", async () => {
    expect(await getClientIP()).toBe("unknown");
  });

  it("uses x-real-ip on Vercel", async () => {
    vi.stubEnv("VERCEL", "1");
    expect(await getClientIP()).toBe("203.0.113.1");
  });

  it("uses x-real-ip behind a trusted proxy", async () => {
    mockEnv.TRUST_PROXY = true;
    expect(await getClientIP()).toBe("203.0.113.1");
  });
});
