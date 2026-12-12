"use client";

import { useEffect, type AnchorHTMLAttributes, type ReactNode } from "react";
import { sendStat } from "@/lib/analytics/beacon";
import type { StatMetric } from "@/lib/analytics/metrics";

/** Sends one anonymous count when the page mounts (e.g. a pack view). Renders nothing. */
export function StatBeacon({ metric, id }: { metric: StatMetric; id: string }) {
  useEffect(() => {
    sendStat(metric, id);
  }, [metric, id]);
  return null;
}

/** A link that sends one anonymous count when clicked (e.g. "Get this pack"). */
export function TrackedLink({
  metric,
  statId,
  children,
  ...props
}: AnchorHTMLAttributes<HTMLAnchorElement> & { metric: StatMetric; statId: string; children: ReactNode }) {
  return (
    <a {...props} onClick={() => sendStat(metric, statId)}>
      {children}
    </a>
  );
}
