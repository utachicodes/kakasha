import { afterEach, describe, expect, it, vi } from "vitest";

// env.ts reads process.env.NEXT_PUBLIC_API_URL once at module load, so each
// case stubs the env first, resets the module registry, and re-imports.
// The module uses `||`, so an empty string exercises the same fallback
// path as a truly unset variable.
afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("API_BASE", () => {
  it("falls back to http://localhost:8000 when NEXT_PUBLIC_API_URL is empty/unset", async () => {
    vi.stubEnv("NEXT_PUBLIC_API_URL", "");
    const { API_BASE } = await import("./env");
    expect(API_BASE).toBe("http://localhost:8000");
  });

  it("uses NEXT_PUBLIC_API_URL when it is set", async () => {
    vi.stubEnv("NEXT_PUBLIC_API_URL", "https://api.example.com");
    const { API_BASE } = await import("./env");
    expect(API_BASE).toBe("https://api.example.com");
  });
});
