import clsx from "clsx";

/** Small "PRO" marker for Creator Pro creators in discovery and search (same look as the profile badge). */
export function ProMarker({ className }: { className?: string }) {
  return (
    <span
      data-testid="pro-marker"
      title="Creator Pro"
      className={clsx(
        "relative z-10 inline-flex shrink-0 items-center rounded-full border border-ax-electric/60 bg-ax-electric/15 px-1.5 py-px text-[10px] font-semibold leading-4 tracking-wide text-ax-white",
        className,
      )}
    >
      PRO
    </span>
  );
}
