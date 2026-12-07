import clsx from "clsx";
import type { AiDisclosure } from "@/lib/types";

const AI_BADGE: Record<AiDisclosure, string> = {
  "Human-Performed": "border-ax-border text-ax-silver",
  "AI-Assisted": "border-status-warning/50 text-status-warning",
  "AI-Generated": "border-ax-electric/60 text-[#a78bfa]",
};

export function AiBadge({ value, className }: { value: AiDisclosure; className?: string }) {
  return (
    <span
      className={clsx("rounded border px-1.5 py-0.5 text-[11px] font-medium", AI_BADGE[value], className)}
      title="AI disclosure"
      data-testid="ai-badge"
    >
      {value}
    </span>
  );
}
