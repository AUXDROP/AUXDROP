"use client";

import type { StatMetric } from "./metrics";

const sent = new Set<string>();

/**
 * Sends one anonymous analytics count (Creator Pro stats) to /api/stats.
 * Each metric + subject is sent at most once per page session; the server
 * de-duplicates further. Never throws and never blocks the UI.
 */
export function sendStat(metric: StatMetric, id: string | null | undefined): void {
  if (!id || typeof window === "undefined") return;
  const key = `${metric}:${id}`;
  if (sent.has(key)) return;
  sent.add(key);
  const body = JSON.stringify({ metric, id });
  try {
    if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
      if (navigator.sendBeacon("/api/stats", new Blob([body], { type: "application/json" }))) return;
    }
    if (typeof fetch === "function") {
      void fetch("/api/stats", { method: "POST", body, keepalive: true, headers: { "content-type": "application/json" } }).catch(() => {});
    }
  } catch {
    // Stats are best effort.
  }
}

/** Test helper. */
export function _resetSentStats() {
  sent.clear();
}
