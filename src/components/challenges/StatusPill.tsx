import clsx from "clsx";
import type { ChallengeStatus } from "@/lib/types";
import { STATUS_LABELS } from "@/lib/challenges/status";

const STYLE: Record<ChallengeStatus, string> = {
  open: "border-status-success/50 text-status-success",
  upcoming: "border-status-info/50 text-status-info",
  closed: "border-ax-border text-ax-muted",
};

export function StatusPill({ status, className }: { status: ChallengeStatus; className?: string }) {
  return (
    <span
      data-testid="challenge-status"
      className={clsx("rounded-full border bg-ax-black/80 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide", STYLE[status], className)}
    >
      {STATUS_LABELS[status]}
    </span>
  );
}
