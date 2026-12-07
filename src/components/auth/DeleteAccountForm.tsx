"use client";

import { useActionState } from "react";
import { deleteAccountAction, type DeleteState } from "@/app/account/actions";
import { inputClass } from "@/components/forms/Field";

export function DeleteAccountForm({ username }: { username: string }) {
  const [state, action, pending] = useActionState<DeleteState, FormData>(deleteAccountAction, {});
  return (
    <form action={action} className="flex flex-col gap-3">
      <label htmlFor="confirm" className="text-sm text-ax-silver">
        Type <span className="font-semibold text-ax-white">{username}</span> to confirm
      </label>
      <input id="confirm" name="confirm" autoComplete="off" className={inputClass} />
      {state.error && <p role="alert" className="text-xs text-status-error">{state.error}</p>}
      <button type="submit" disabled={pending}
        className="self-start rounded-md border border-status-error px-4 py-2 text-sm font-semibold text-status-error hover:bg-status-error/10 disabled:opacity-60">
        {pending ? "Deleting…" : "Delete my account"}
      </button>
    </form>
  );
}
