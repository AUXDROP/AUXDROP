"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth/session";
import { getSiteUrl } from "@/lib/env";
import { limiter } from "@/lib/rate-limit";
import { commerceStore } from "@/lib/commerce/context";
import { getPaymentGateway } from "@/lib/commerce/gateway";
import {
  connectPayouts,
  openBillingPortal,
  refreshPayout,
  startCommissionCheckout,
  startPackCheckout,
  startProCheckout,
  type ProInterval,
} from "@/lib/commerce/service";
import type { Result } from "@/lib/publish/service";

type UrlResult = Result<{ url: string }> & { signedOut?: boolean };

async function ctx() {
  const user = await getCurrentUser();
  const store = commerceStore();
  return { user, store, gateway: getPaymentGateway() };
}

async function guarded(fn: () => Promise<UrlResult>): Promise<UrlResult> {
  try {
    return await fn();
  } catch (e) {
    console.error("[commerce] failed:", (e as Error).message);
    return { ok: false, error: "Something went wrong with checkout. Please try again." };
  }
}

/** Buy (or get, if free) a pack. Returns Stripe Checkout or the purchases page. */
export async function buyPackAction(slug: unknown): Promise<UrlResult> {
  return guarded(async () => {
    const { user, store, gateway } = await ctx();
    if (!user) return { ok: false, error: "Sign in to get this pack.", signedOut: true };
    if (typeof slug !== "string" || !/^[a-z0-9-]{1,100}$/.test(slug)) return { ok: false, error: "Pack not found." };
    if (!store) return { ok: false, error: "Checkout isn't switched on yet." };
    if (!limiter("checkout").check(`checkout:${user.id}`).allowed) return { ok: false, error: "Too many checkout attempts. Try again in an hour." };
    const res = await startPackCheckout(store, gateway, { id: user.id, email: user.email }, slug, getSiteUrl());
    if (res.ok) revalidatePath("/account/purchases");
    return res;
  });
}

export async function payCommissionAction(commissionId: unknown): Promise<UrlResult> {
  return guarded(async () => {
    const { user, store, gateway } = await ctx();
    if (!user) return { ok: false, error: "Sign in first.", signedOut: true };
    if (typeof commissionId !== "string" || !/^[0-9a-f-]{36}$/i.test(commissionId)) return { ok: false, error: "Commission not found." };
    if (!store) return { ok: false, error: "Checkout isn't switched on yet." };
    if (!limiter("checkout").check(`checkout:${user.id}`).allowed) return { ok: false, error: "Too many checkout attempts. Try again in an hour." };
    const res = await startCommissionCheckout(store, gateway, { id: user.id, email: user.email }, commissionId, getSiteUrl());
    if (res.ok) revalidatePath(`/account/commissions/${commissionId}`);
    return res;
  });
}

export async function connectPayoutsAction(): Promise<UrlResult> {
  return guarded(async () => {
    const { user, store, gateway } = await ctx();
    if (!user) return { ok: false, error: "Sign in first.", signedOut: true };
    if (!store) return { ok: false, error: "Payouts aren't switched on yet." };
    const res = await connectPayouts(store, gateway, { id: user.id, email: user.email }, getSiteUrl());
    revalidatePath("/account/selling");
    return res;
  });
}

export async function refreshPayoutAction(): Promise<Result<object>> {
  const { user, store, gateway } = await ctx();
  if (!user || !store) return { ok: false, error: "Sign in first." };
  try {
    await refreshPayout(store, gateway, user.id);
  } catch (e) {
    console.error("[commerce] refresh failed:", (e as Error).message);
    return { ok: false, error: "Couldn't reach Stripe. Try again." };
  }
  revalidatePath("/account/selling");
  return { ok: true };
}

export async function payoutDashboardAction(): Promise<UrlResult> {
  return guarded(async () => {
    const { user, store, gateway } = await ctx();
    if (!user || !store) return { ok: false, error: "Sign in first.", signedOut: !user };
    const row = await store.getPayout(user.id);
    if (!row || gateway.mode === "off") return { ok: false, error: "Connect payouts first." };
    return { ok: true, url: await gateway.dashboardLink(row.stripeAccountId) };
  });
}

export async function upgradeProAction(interval: unknown): Promise<UrlResult> {
  return guarded(async () => {
    const { user, store, gateway } = await ctx();
    if (!user) return { ok: false, error: "Sign in first.", signedOut: true };
    if (!store) return { ok: false, error: "Creator Pro isn't available yet." };
    const i: ProInterval = interval === "year" ? "year" : "month";
    const res = await startProCheckout(store, gateway, { id: user.id, email: user.email }, i, getSiteUrl());
    revalidatePath("/account/plan");
    return res;
  });
}

export async function billingPortalAction(): Promise<UrlResult> {
  return guarded(async () => {
    const { user, store, gateway } = await ctx();
    if (!user || !store) return { ok: false, error: "Sign in first.", signedOut: !user };
    const res = await openBillingPortal(store, gateway, user.id, getSiteUrl());
    revalidatePath("/account/plan");
    return res;
  });
}
