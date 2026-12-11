import clsx from "clsx";
import type { PackDeliverable } from "@/lib/types";
import { deliverableLabel } from "@/lib/validation/pack";

/** Only rows with both an engine and a version become badges. */
export function displayableLabels(labels: PackDeliverable[]): PackDeliverable[] {
  return labels.filter((d) => d.target && d.engineVersion.trim() && d.testedOn);
}

/**
 * "Creator-tested: Unity 6.0" chips. Each comes from a pack_deliverables row
 * with a version, a tested date, and the creator's attestation; AUXDROP does
 * not test files itself and never says "compatible" or "engine-ready".
 */
export function EngineLabels({ labels, compact = false, className }: { labels: PackDeliverable[]; compact?: boolean; className?: string }) {
  const shown = displayableLabels(labels);
  if (shown.length === 0) return null;
  return (
    <ul className={clsx("flex flex-wrap gap-1.5", className)} aria-label="Creator-tested in" data-testid="engine-labels">
      {shown.map((d) => (
        <li
          key={d.id}
          data-testid="engine-label"
          data-engine={d.target}
          title={`Tested by the creator on ${d.testedOn}. AUXDROP doesn't test files.`}
          className="tabular rounded border border-status-info/40 bg-status-info/10 px-1.5 py-0.5 text-[11px] font-semibold text-ax-white"
        >
          {compact ? "" : "Creator-tested: "}
          {deliverableLabel(d.target, d.engineVersion)}
        </li>
      ))}
    </ul>
  );
}
