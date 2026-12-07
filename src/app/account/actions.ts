"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth/session";
import { deleteMyAccount } from "@/lib/account/service";
import { LOCAL_SESSION_COOKIE } from "@/lib/auth/local";

export interface DeleteState {
  error?: string;
}

/** Permanently deletes the account after the user types their username. */
export async function deleteAccountAction(_prev: DeleteState, fd: FormData): Promise<DeleteState> {
  const user = await getCurrentUser();
  if (!user) return { error: "Sign in again to delete your account." };
  const typed = String(fd.get("confirm") ?? "").trim().replace(/^@/, "").toLowerCase();
  if (typed !== user.username) return { error: `Type ${user.username} to confirm.` };

  const result = await deleteMyAccount(user.id);
  if (!result.ok) return { error: result.error };
  (await cookies()).delete(LOCAL_SESSION_COOKIE);
  revalidatePath("/");
  redirect("/?account=deleted");
}
