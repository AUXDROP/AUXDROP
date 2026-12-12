"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import type { Result } from "@/lib/publish/service";

/**
 * A button that calls a server action returning a URL (Stripe Checkout,
 * onboarding, billing portal, or an in-app page) and sends the browser there.
 */
export function ActionButton({
  action,
  children,
  className,
  testId,
  disabled = false,
  variant = "primary",
}: {
  action: () => Promise<Result<{ url: string }> & { signedOut?: boolean }>;
  children: React.ReactNode;
  className?: string;
  testId?: string;
  disabled?: boolean;
  variant?: "primary" | "secondary";
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function go() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await action();
      if (!res.ok) {
        if (res.signedOut) return router.push(`/auth?next=${encodeURIComponent(window.location.pathname)}`);
        setError(res.error);
        return;
      }
      if (/^https:\/\//.test(res.url)) window.location.assign(res.url);
      else {
        router.push(res.url);
        router.refresh();
      }
    } catch {
      setError("Something went wrong. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-1.5">
      <button
        type="button"
        onClick={go}
        disabled={busy || disabled}
        data-testid={testId}
        className={clsx(
          "rounded-lg px-4 py-2.5 text-center text-sm font-semibold disabled:opacity-50",
          variant === "primary" ? "bg-ax-signal hover:bg-ax-signal/90" : "border border-ax-border hover:border-ax-silver",
          className,
        )}
      >
        {busy ? "One moment…" : children}
      </button>
      {error && (
        <p role="alert" className="text-xs text-status-error" data-testid={testId ? `${testId}-error` : undefined}>
          {error}
        </p>
      )}
    </div>
  );
}
