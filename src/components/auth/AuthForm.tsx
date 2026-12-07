"use client";

import Link from "next/link";
import { useActionState } from "react";
import clsx from "clsx";
import { signInAction, signUpAction, type AuthFormState } from "@/app/auth/actions";
import { Field, inputClass } from "@/components/forms/Field";

const initial: AuthFormState = { status: "idle" };

export function AuthForm({ mode, next }: { mode: "signin" | "signup"; next: string }) {
  const [state, action, pending] = useActionState(mode === "signin" ? signInAction : signUpAction, initial);
  const fe = state.fieldErrors ?? {};
  const v = state.values ?? {};
  const tab = (m: "signin" | "signup") => `/auth?${new URLSearchParams({ ...(m === "signup" ? { mode: "signup" } : {}), next })}`;

  if (state.status === "confirm-email") {
    return (
      <div className="rounded-lg border border-ax-border bg-ax-dark p-6 text-center" data-testid="confirm-email">
        <h2 className="font-display text-lg font-semibold">Check your email</h2>
        <p className="mt-2 text-sm text-ax-silver">{state.message}</p>
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-ax-border bg-ax-dark p-6">
      <div role="tablist" aria-label="Account" className="mb-5 grid grid-cols-2 rounded-md border border-ax-border p-0.5 text-sm">
        {(["signin", "signup"] as const).map((m) => (
          <Link
            key={m}
            role="tab"
            aria-selected={mode === m}
            href={tab(m)}
            replace
            className={clsx(
              "rounded px-3 py-1.5 text-center font-semibold",
              mode === m ? "bg-ax-black text-ax-white" : "text-ax-silver hover:text-ax-white",
            )}
          >
            {m === "signin" ? "Sign in" : "Create account"}
          </Link>
        ))}
      </div>

      <form action={action} className="flex flex-col gap-4" noValidate>
        <input type="hidden" name="next" value={next} />
        {mode === "signup" && (
          <>
            <Field id="displayName" label="Display name" error={fe.displayName}>
              <input id="displayName" name="displayName" autoComplete="name" required maxLength={60}
                defaultValue={v.displayName} aria-invalid={!!fe.displayName} className={inputClass} />
            </Field>
            <Field id="username" label="Username" error={fe.username} hint="Your portfolio lives at auxdrop.com/u/username">
              <div className="flex items-center rounded-md border border-ax-border bg-ax-black focus-within:border-ax-silver">
                <span className="pl-3 text-sm text-ax-muted">@</span>
                <input id="username" name="username" autoComplete="username" required minLength={3} maxLength={30}
                  pattern="[a-z0-9][a-z0-9._\-]{2,29}" defaultValue={v.username} aria-invalid={!!fe.username}
                  className="w-full bg-transparent px-1 py-2 text-sm text-ax-white focus:outline-none" />
              </div>
            </Field>
          </>
        )}
        <Field id="email" label="Email" error={fe.email}>
          <input id="email" name="email" type="email" autoComplete="email" required defaultValue={v.email}
            aria-invalid={!!fe.email} className={inputClass} />
        </Field>
        <Field id="password" label="Password" error={fe.password} hint={mode === "signup" ? "At least 8 characters" : undefined}>
          <input id="password" name="password" type="password" required minLength={mode === "signup" ? 8 : 1}
            autoComplete={mode === "signup" ? "new-password" : "current-password"} aria-invalid={!!fe.password} className={inputClass} />
        </Field>

        {state.status === "error" && state.message && (
          <p role="alert" data-testid="auth-error" className="rounded-md border border-status-error/40 bg-status-error/10 px-3 py-2 text-sm text-status-error">
            {state.message}
          </p>
        )}

        <button type="submit" disabled={pending}
          className="mt-1 rounded-md bg-ax-signal px-4 py-2.5 text-sm font-semibold text-ax-white hover:bg-ax-signal/90 disabled:opacity-60">
          {pending ? "Please wait…" : mode === "signin" ? "Sign in" : "Create account"}
        </button>
      </form>
    </div>
  );
}
