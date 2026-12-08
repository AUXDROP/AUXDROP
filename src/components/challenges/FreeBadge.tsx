import clsx from "clsx";

/** Launch challenges are always free to enter (CLAUDE.md §1): say so on every challenge surface. */
export function FreeBadge({ className }: { className?: string }) {
  return (
    <span
      data-testid="free-badge"
      className={clsx("rounded-full bg-ax-electric/30 px-2 py-0.5 text-[11px] font-bold tracking-wide text-[#d8c6ff]", className)}
    >
      FREE
    </span>
  );
}
