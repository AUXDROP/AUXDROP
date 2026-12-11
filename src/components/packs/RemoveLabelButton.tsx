"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { removePackLabelAction } from "@/app/admin/actions";

/** Admin-only: removes a misleading creator-tested label (logged in the moderation log). */
export function RemoveLabelButton({ deliverableId, label }: { deliverableId: string; label: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        disabled={pending}
        data-testid="remove-label"
        onClick={() =>
          start(async () => {
            const note = window.prompt(`Why remove "${label}"? (optional)`) ?? "";
            const res = await removePackLabelAction({ deliverableId, note });
            if (!res.ok) setError(res.error);
            else router.refresh();
          })
        }
        className="text-xs font-semibold text-status-error hover:underline disabled:opacity-60"
      >
        {pending ? "Removing…" : "Remove label"}
      </button>
      {error && <span className="text-xs text-status-error">{error}</span>}
    </span>
  );
}
