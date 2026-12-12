/**
 * Prices, platform fees, and hosted-file limits. The database repeats every
 * number (migration 20261214000000_commerce_packaging_commissions.sql:
 * platform_fee_bps(), packs/commissions CHECKs, check_pack_file()).
 */

/** 10% standard fee, 5% for Creator Pro (basis points). */
export const STANDARD_FEE_BPS = 1000;
export const PRO_FEE_BPS = 500;

/** Creator Pro prices shown in the app; the Stripe prices (STRIPE_PRO_PRICE_ID / _YEARLY_) must match. */
export const PRO_PRICE_LABELS = { month: "$9 / month", year: "$79 / year" } as const;

export const feeBpsFor = (isPro: boolean) => (isPro ? PRO_FEE_BPS : STANDARD_FEE_BPS);

/** Pack prices: free (0) or $1.00 to $1,000.00. */
export const MIN_PRICE_CENTS = 100;
export const MAX_PACK_PRICE_CENTS = 100_000;
/** Commission quotes: free (0) or $1.00 to $50,000.00. */
export const MAX_COMMISSION_CENTS = 5_000_000;

export const PACK_FILE_LIMITS = {
  maxFiles: 200,
  maxFileBytes: 50 * 1024 * 1024,
  freePackBytes: 500 * 1024 * 1024,
  proPackBytes: 2 * 1024 * 1024 * 1024,
  maxSeconds: 3600,
} as const;

export function packStorageLimit(isPro: boolean): number {
  return isPro ? PACK_FILE_LIMITS.proPackBytes : PACK_FILE_LIMITS.freePackBytes;
}

/** Splits a charge into AUXDROP's fee and the creator's payout (fee rounded to the nearest cent). */
export function splitAmount(amountCents: number, feeBps: number): { platformFeeCents: number; creatorPayoutCents: number } {
  if (!Number.isInteger(amountCents) || amountCents < 0) throw new Error("Amount must be a whole number of cents");
  if (!Number.isInteger(feeBps) || feeBps < 0 || feeBps > 3000) throw new Error("Fee out of range");
  const platformFeeCents = Math.round((amountCents * feeBps) / 10_000);
  return { platformFeeCents, creatorPayoutCents: amountCents - platformFeeCents };
}

export function isValidPackPrice(cents: number | null): boolean {
  return cents === null || cents === 0 || (Number.isInteger(cents) && cents >= MIN_PRICE_CENTS && cents <= MAX_PACK_PRICE_CENTS);
}

/** "$12.00", "Free". */
export function formatUsd(cents: number): string {
  if (cents === 0) return "Free";
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
}

/** "12.5" (dollars typed in a form) -> 1250 cents; null for blank or invalid. */
export function dollarsToCents(input: string | number | null | undefined): number | null {
  if (input === null || input === undefined) return null;
  const s = String(input).trim().replace(/^\$/, "").replace(/,/g, "");
  if (s === "") return null;
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(s)) return null;
  return Math.round(Number(s) * 100);
}

export function feePercent(bps: number): string {
  return `${bps / 100}%`;
}
