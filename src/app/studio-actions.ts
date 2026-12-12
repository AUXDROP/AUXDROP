"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth/session";
import { getSiteUrl } from "@/lib/env";
import { limiter } from "@/lib/rate-limit";
import type { Result } from "@/lib/publish/service";
import { getStudioGateway, studioBackendForCurrentUser, studioPlanStore } from "@/lib/studio/context";
import {
  deleteSavedSearch,
  editShortlistNote,
  openStudioBilling,
  saveSearch,
  shortlistCreator,
  startStudioCheckout,
  unshortlistCreator,
} from "@/lib/studio/service";

type UrlResult = Result<{ url: string }> & { signedOut?: boolean };
type Plain = Result<object> & { signedOut?: boolean };

async function guarded<T extends { ok: boolean }>(fn: () => Promise<T>, fallback: string): Promise<T | { ok: false; error: string }> {
  try {
    return await fn();
  } catch (e) {
    console.error("[studio] failed:", (e as Error).message);
    return { ok: false, error: fallback };
  }
}

export async function upgradeStudioAction(): Promise<UrlResult> {
  return guarded(async (): Promise<UrlResult> => {
    const user = await getCurrentUser();
    if (!user) return { ok: false, error: "Sign in first.", signedOut: true };
    const store = studioPlanStore();
    if (!store) return { ok: false, error: "AUXDROP Studio isn't available yet." };
    if (!limiter("checkout").check(`checkout:${user.id}`).allowed) return { ok: false, error: "Too many checkout attempts. Try again in an hour." };
    const res = await startStudioCheckout(store, getStudioGateway(), { id: user.id, email: user.email }, getSiteUrl());
    revalidatePath("/account/studio");
    return res;
  }, "Something went wrong with checkout. Please try again.");
}

export async function studioBillingAction(): Promise<UrlResult> {
  return guarded(async (): Promise<UrlResult> => {
    const user = await getCurrentUser();
    const store = studioPlanStore();
    if (!user || !store) return { ok: false, error: "Sign in first.", signedOut: !user };
    const res = await openStudioBilling(store, getStudioGateway(), user.id, getSiteUrl());
    revalidatePath("/account/studio");
    return res;
  }, "Something went wrong. Please try again.");
}

export async function toggleShortlistAction(username: unknown, add: unknown): Promise<Plain> {
  return guarded(async (): Promise<Plain> => {
    const c = await studioBackendForCurrentUser();
    if (!c.ok) return c;
    if (typeof username !== "string" || !/^[a-z0-9][a-z0-9._-]{1,39}$/.test(username)) return { ok: false, error: "Creator not found." };
    let res: Result<object>;
    if (add === true) {
      res = await shortlistCreator(c.backend, username);
    } else {
      const creator = await c.backend.findCreator(username);
      res = creator ? await unshortlistCreator(c.backend, creator.id) : { ok: false, error: "Creator not found." };
    }
    revalidatePath("/account/studio");
    revalidatePath(`/u/${username}`);
    return res;
  }, "That didn't save. Please try again.");
}

export async function shortlistNoteAction(creatorId: unknown, note: unknown): Promise<Plain> {
  return guarded(async (): Promise<Plain> => {
    const c = await studioBackendForCurrentUser();
    if (!c.ok) return c;
    const res = await editShortlistNote(c.backend, String(creatorId ?? ""), note);
    revalidatePath("/account/studio");
    return res;
  }, "That didn't save. Please try again.");
}

export async function removeFromShortlistAction(creatorId: unknown): Promise<Plain> {
  return guarded(async (): Promise<Plain> => {
    const c = await studioBackendForCurrentUser();
    if (!c.ok) return c;
    const res = await unshortlistCreator(c.backend, String(creatorId ?? ""));
    revalidatePath("/account/studio");
    return res;
  }, "That didn't save. Please try again.");
}

export async function saveSearchAction(scope: unknown, query: unknown, name: unknown): Promise<Plain> {
  return guarded(async (): Promise<Plain> => {
    const c = await studioBackendForCurrentUser();
    if (!c.ok) return c;
    const res = await saveSearch(c.backend, { scope, query, name });
    revalidatePath("/account/studio");
    return res.ok ? { ok: true } : res;
  }, "That didn't save. Please try again.");
}

export async function deleteSavedSearchAction(id: unknown): Promise<Plain> {
  return guarded(async (): Promise<Plain> => {
    const c = await studioBackendForCurrentUser();
    if (!c.ok) return c;
    const res = await deleteSavedSearch(c.backend, String(id ?? ""));
    revalidatePath("/account/studio");
    return res;
  }, "That didn't delete. Please try again.");
}
