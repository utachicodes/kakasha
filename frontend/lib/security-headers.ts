export type HeaderEntry = { key: string; value: string };

/**
 * Baseline security headers applied to every route (see next.config.mjs).
 * A Content-Security-Policy is intentionally not set here yet: Next inline
 * scripts and KaTeX/MathLive need a nonce or report-only rollout first.
 */
export const securityHeaders: HeaderEntry[] = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  },
];
