"use client";

import { useEffect } from "react";

const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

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
        fetch(`${API}/api/errors`, {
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
      const reason = event.reason;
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
