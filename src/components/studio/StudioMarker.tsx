import clsx from "clsx";

/** Small marker for AUXDROP Studio members: a paying studio account, not an identity check. */
export function StudioMarker({ className }: { className?: string }) {
  return (
    <span
      title="AUXDROP Studio member"
      data-testid="studio-marker"
      className={clsx(
        "inline-flex items-center rounded-full border border-status-info/60 bg-status-info/15 px-2 py-0.5 text-xs font-semibold text-ax-white",
        className,
      )}
    >
      STUDIO
    </span>
  );
}
