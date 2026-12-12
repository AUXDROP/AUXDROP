"use client";

import { useState, useTransition } from "react";
import clsx from "clsx";
import type { StorageActionResult } from "@/app/admin/storage/actions";

export function StorageActionButton({
  label,
  action,
  disabled,
  testId,
}: {
  label: string;
  action: () => Promise<StorageActionResult>;
  disabled?: boolean;
  testId: string;
}) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<StorageActionResult | null>(null);
  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        data-testid={testId}
        disabled={disabled || pending}
        onClick={() => start(async () => setResult(await action()))}
        className="self-start rounded-md bg-ax-signal px-4 py-2 text-sm font-semibold hover:bg-ax-signal/90 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {pending ? "Working…" : label}
      </button>
      {result && (
        <p role="status" className={clsx("text-sm", result.ok ? "text-status-success" : "text-status-error")}>
          {result.message}
        </p>
      )}
    </div>
  );
}
