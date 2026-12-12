"use client";

import { useState, useTransition } from "react";
import { optOutAction } from "@/app/opt-out/actions";
import { Field, inputClass } from "@/components/forms/Field";
import { OPT_OUT_SOURCES, type OptOutSource } from "@/lib/marketing/types";

const LABELS: Record<OptOutSource, string> = {
  any: "Everywhere",
  reddit: "Reddit",
  itch: "itch.io",
  discord: "Discord",
  email: "Email",
};

export function OptOutForm() {
  const [source, setSource] = useState<OptOutSource>("any");
  const [handle, setHandle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pending, start] = useTransition();

  if (done) {
    return (
      <p role="status" className="rounded-lg border border-status-success/40 bg-status-success/10 px-4 py-3 text-sm text-status-success" data-testid="opt-out-done">
        Done. We won&apos;t contact you about AUXDROP again.
      </p>
    );
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          const res = await optOutAction({ source, handle });
          if (res.ok) setDone(true);
          else setError(res.error);
        });
      }}
    >
      <Field id="opt-out-source" label="Where did we reach you?">
        <select id="opt-out-source" value={source} onChange={(e) => setSource(e.target.value as OptOutSource)} className={inputClass}>
          {OPT_OUT_SOURCES.map((s) => (
            <option key={s} value={s}>{LABELS[s]}</option>
          ))}
        </select>
      </Field>
      <Field id="opt-out-handle" label="Your username, profile link, or email" error={error ?? undefined}>
        <input
          id="opt-out-handle"
          value={handle}
          onChange={(e) => setHandle(e.target.value)}
          maxLength={300}
          required
          placeholder="u/yourname, yourname.itch.io, or you@example.com"
          className={inputClass}
          aria-invalid={!!error}
        />
      </Field>
      <button type="submit" disabled={pending} className="self-start rounded-md bg-ax-signal px-4 py-2 text-sm font-semibold text-ax-white disabled:opacity-50" data-testid="opt-out-submit">
        {pending ? "Saving…" : "Don't contact me"}
      </button>
    </form>
  );
}
