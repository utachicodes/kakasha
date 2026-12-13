"use client";

import { useEffect } from "react";
import { API_BASE } from "@/lib/env";

/**
 * Registers the service worker (production builds only) and forwards
 * uncaught client errors to POST /api/errors so they land in the
 * backend error table instead of vanishing.
 */
export default function PwaClient() {
  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        /* PWA is progressive enhancement; ignore registration failures */
      });
    }
    function report(message: string) {
      try {
        fetch(`${API_BASE}/api/errors`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          keepalive: true,
          body: JSON.stringify({ message: message.slice(0, 500), url: window.location.href }),
        }).catch(() => {});
      } catch {
        /* reporting must never break the page */
      }
    }
    function onError(event: ErrorEvent) {
      report(event.message || "unknown error");
    }
    function onRejection(event: PromiseRejectionEvent) {
      // lib.dom types PromiseRejectionEvent.reason loosely (untyped); hold
      // it as unknown so no implicit loose type propagates into reporting.
      const reason: unknown = event.reason;
      report(reason instanceof Error ? reason.message : String(reason));
    }
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);

  return null;
}
