import clsx from "clsx";

/**
 * Challenges are framed as game-audio briefs (studio-style prompts for portfolio
 * pieces), not freebies. Entry stays free; that's said in the rules, not a badge.
 */
export function BriefBadge({ className }: { className?: string }) {
  return (
    <span
      data-testid="brief-badge"
      className={clsx("rounded-full bg-ax-electric/30 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-[#d8c6ff]", className)}
    >
      Game audio brief
    </span>
  );
}
