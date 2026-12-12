/**
 * Minimal Stripe REST client (no SDK): form-encoded requests, idempotency keys,
 * and webhook signature checks. Server-only: callers pass the secret key, which
 * never leaves the server. Docs: https://docs.stripe.com/api,
 * https://docs.stripe.com/webhooks#verify-manually.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

export interface StripeEnv {
  secretKey: string | null;
  webhookSecret: string | null;
  proPriceId: string | null;
  proYearlyPriceId: string | null;
}

export function stripeEnv(env: NodeJS.ProcessEnv = process.env): StripeEnv {
  const v = (s: string | undefined) => (s?.trim() ? s.trim() : null);
  return {
    secretKey: v(env.STRIPE_SECRET_KEY),
    webhookSecret: v(env.STRIPE_WEBHOOK_SECRET),
    proPriceId: v(env.STRIPE_PRO_PRICE_ID),
    proYearlyPriceId: v(env.STRIPE_PRO_YEARLY_PRICE_ID),
  };
}

type FormValue = string | number | boolean | null | undefined | FormObject | FormValue[];
interface FormObject {
  [k: string]: FormValue;
}

/** Stripe's bracket encoding: { a: { b: 1 }, c: [ { d: 2 } ] } -> a[b]=1&c[0][d]=2. */
export function encodeForm(obj: FormObject): string {
  const out = new URLSearchParams();
  const walk = (prefix: string, v: FormValue) => {
    if (v === null || v === undefined) return;
    if (Array.isArray(v)) v.forEach((x, i) => walk(`${prefix}[${i}]`, x));
    else if (typeof v === "object") for (const [k, x] of Object.entries(v)) walk(prefix ? `${prefix}[${k}]` : k, x);
    else out.append(prefix, String(v));
  };
  walk("", obj);
  return out.toString();
}

export class StripeError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
  }
}

export async function stripeRequest<T>(
  secretKey: string,
  method: "GET" | "POST",
  path: string,
  params: FormObject = {},
  opts: { idempotencyKey?: string; fetchImpl?: typeof fetch } = {},
): Promise<T> {
  const body = encodeForm(params);
  const url = `https://api.stripe.com/v1/${path}${method === "GET" && body ? `?${body}` : ""}`;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${secretKey}`,
    "Stripe-Version": "2024-06-20",
  };
  if (method === "POST") headers["Content-Type"] = "application/x-www-form-urlencoded";
  if (opts.idempotencyKey) headers["Idempotency-Key"] = opts.idempotencyKey;
  const res = await (opts.fetchImpl ?? fetch)(url, {
    method,
    headers,
    body: method === "POST" ? body : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  const json = (await res.json().catch(() => ({}))) as { error?: { message?: string; code?: string } } & T;
  if (!res.ok) {
    throw new StripeError(json.error?.message ?? `Stripe request failed (${res.status})`, res.status, json.error?.code);
  }
  return json;
}

/** Stripe-Signature header for a payload (tests and local tooling). */
export function signStripePayload(payload: string, secret: string, timestamp: number): string {
  const sig = createHmac("sha256", secret).update(`${timestamp}.${payload}`).digest("hex");
  return `t=${timestamp},v1=${sig}`;
}

/**
 * Verifies a webhook's Stripe-Signature header against the raw body. Rejects
 * signatures older than `toleranceSec` (replay protection).
 */
export function verifyStripeSignature(
  payload: string,
  header: string | null,
  secret: string,
  nowSec = Math.floor(Date.now() / 1000),
  toleranceSec = 300,
): boolean {
  if (!header) return false;
  let t = NaN;
  const sigs: string[] = [];
  for (const part of header.split(",")) {
    const [k, v] = part.split("=", 2);
    if (k?.trim() === "t") t = Number(v);
    else if (k?.trim() === "v1" && v) sigs.push(v.trim());
  }
  if (!Number.isFinite(t) || sigs.length === 0) return false;
  if (Math.abs(nowSec - t) > toleranceSec) return false;
  const expected = Buffer.from(createHmac("sha256", secret).update(`${t}.${payload}`).digest("hex"));
  return sigs.some((s) => {
    const b = Buffer.from(s);
    return b.length === expected.length && timingSafeEqual(b, expected);
  });
}
