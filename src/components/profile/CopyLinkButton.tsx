"use client";

import { useState } from "react";

export function CopyLinkButton({ path, label = "Copy link" }: { path: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(new URL(path, window.location.origin).toString());
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } catch {
          /* clipboard blocked; nothing to do */
        }
      }}
      className="rounded-full border border-ax-border px-3.5 py-1.5 text-sm font-semibold hover:border-ax-silver"
    >
      <span aria-live="polite">{copied ? "Link copied" : label}</span>
    </button>
  );
}
