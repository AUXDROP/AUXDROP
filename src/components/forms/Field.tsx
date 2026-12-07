import clsx from "clsx";
import type { ReactNode } from "react";

export const inputClass =
  "w-full rounded-md border border-ax-border bg-ax-black px-3 py-2 text-sm text-ax-white placeholder:text-ax-muted focus:border-ax-silver focus:outline-none aria-[invalid=true]:border-status-error";

/** Label + control + hint/error, with ids wired for screen readers. */
export function Field({
  id,
  label,
  error,
  hint,
  children,
  className,
}: {
  id: string;
  label: ReactNode;
  error?: string;
  hint?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={clsx("flex flex-col gap-1.5", className)}>
      <label htmlFor={id} className="text-sm font-medium text-ax-white">
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-xs text-status-error" data-testid={`error-${id}`}>
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-xs text-ax-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
