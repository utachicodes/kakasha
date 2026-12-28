import { describe, expect, it } from "vitest";
import { securityHeaders } from "./security-headers";

const get = (k: string) => securityHeaders.find((h) => h.key === k)?.value;

describe("securityHeaders", () => {
  it("blocks MIME sniffing", () => {
    expect(get("X-Content-Type-Options")).toBe("nosniff");
  });
  it("denies framing via both X-Frame-Options and frame-ancestors", () => {
    expect(get("X-Frame-Options")).toBe("DENY");
    expect(get("Content-Security-Policy")).toContain("frame-ancestors 'none'");
  });
  it("sets a referrer policy and disables unused powerful features", () => {
    expect(get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
    expect(get("Permissions-Policy")).toMatch(/camera=\(\).*microphone=\(\)/);
  });
  it("has no duplicate header keys", () => {
    const keys = securityHeaders.map((h) => h.key);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
