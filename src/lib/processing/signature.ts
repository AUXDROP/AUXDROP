/**
 * HMAC-SHA256 signatures between the app and the FFmpeg worker, both ways:
 *   X-Auxdrop-Signature: t=<unix seconds>,v1=<hex HMAC of "<t>.<raw body>">
 * Same scheme as Stripe's. worker/lib/signature.mjs is the worker's copy;
 * a unit test checks the two agree.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

export const SIGNATURE_HEADER = "x-auxdrop-signature";
export const SIGNATURE_TOLERANCE_SECONDS = 300;

export function signBody(body: string, secret: string, nowSeconds = Math.floor(Date.now() / 1000)): string {
  const mac = createHmac("sha256", secret).update(`${nowSeconds}.${body}`).digest("hex");
  return `t=${nowSeconds},v1=${mac}`;
}

export function verifyBody(body: string, header: string | null, secret: string, nowSeconds = Math.floor(Date.now() / 1000)): boolean {
  if (!header || !secret) return false;
  const parts = Object.fromEntries(header.split(",").map((p) => p.trim().split("=", 2) as [string, string]));
  const t = Number(parts.t);
  const v1 = parts.v1;
  if (!Number.isInteger(t) || !v1 || !/^[0-9a-f]{64}$/.test(v1)) return false;
  if (Math.abs(nowSeconds - t) > SIGNATURE_TOLERANCE_SECONDS) return false;
  const expected = createHmac("sha256", secret).update(`${t}.${body}`).digest();
  return timingSafeEqual(expected, Buffer.from(v1, "hex"));
}
