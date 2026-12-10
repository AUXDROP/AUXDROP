import clsx from "clsx";

/** Shown when a creator has turned on "Open to work" in their profile. */
export function OpenToWorkBadge({ className }: { className?: string }) {
  return (
    <span
      data-testid="open-to-work"
      className={clsx(
        "inline-flex items-center gap-1.5 rounded-full border border-status-success/40 bg-status-success/10 px-2.5 py-0.5 text-xs font-semibold text-status-success",
        className,
      )}
    >
      <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-status-success" />
      Open to work
    </span>
  );
}
