"use server";

import { headers } from "next/headers";
import { serverMarketingBackend } from "@/lib/marketing/backend";
import { requestOptOut } from "@/lib/marketing/service";
import { limiter } from "@/lib/rate-limit";

/** Public: "don't contact me". Same answer whether or not the handle was ever a lead. */
export async function optOutAction(input: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "local";
  if (!limiter("optOut").check(ip).allowed) return { ok: false, error: "Too many requests. Try again in an hour, or email us." };
  const backend = serverMarketingBackend();
  if (!backend) return { ok: false, error: "This isn't available right now. Please email us instead." };
  try {
    return await requestOptOut(backend, input);
  } catch (e) {
    console.error("[opt-out] failed:", (e as Error).message);
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}
