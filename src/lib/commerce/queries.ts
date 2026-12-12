import "server-only";
import { getBackendMode } from "../backend";
import { createSupabasePublicClient, createSupabaseServerClient } from "../supabase/server";
import { isLocallyHidden, localStore, type LocalOrder } from "../local/store";
import { localPackFiles } from "../pack-files/local-backend";
import { PACK_FILE_COLUMNS, rowToPackFile, type PackFileRow } from "../pack-files/rows";
import type { CreatorPlan, Order, OrderKind, OrderStatus, PackFile, PackSale, PayoutStatus } from "../types";
import { STANDARD_FEE_BPS, feeBpsFor } from "./fees";
import { isLocalPro, localPlan } from "./local-store";

const local = () => getBackendMode() === "local";

/** Public sale facts for a pack page. */
export async function getPackSale(packId: string): Promise<PackSale | null> {
  if (local()) {
    const s = localStore();
    const p = s.packs.get(packId);
    if (!p) return null;
    const files = localPackFiles(packId);
    return {
      priceCents: p.priceCents ?? null,
      fileCount: files.length,
      totalBytes: files.reduce((n, f) => n + f.fileSizeBytes, 0),
      loopCount: files.filter((f) => f.loopable).length,
      sellerReady: !!s.payouts.get(p.creatorId)?.chargesEnabled,
      feeBps: feeBpsFor(isLocalPro(p.creatorId)),
    };
  }
  const client = await createSupabaseServerClient();
  if (!client) return null;
  const { data, error } = await client.rpc("pack_sale", { p_pack_id: packId });
  const r = Array.isArray(data) ? data[0] : null;
  if (error || !r) return null;
  return {
    priceCents: r.price_cents ?? null,
    fileCount: Number(r.file_count ?? 0),
    totalBytes: Number(r.total_bytes ?? 0),
    loopCount: Number(r.loop_count ?? 0),
    sellerReady: r.seller_ready === true,
    feeBps: Number(r.fee_bps ?? STANDARD_FEE_BPS),
  };
}

/** Hosted files of a pack (public facts). */
export async function getPackFiles(packId: string): Promise<PackFile[]> {
  if (local()) return localPackFiles(packId);
  const client = await createSupabaseServerClient();
  if (!client) return [];
  const { data } = await client.from("pack_files").select(PACK_FILE_COLUMNS).eq("pack_id", packId).order("sort_order");
  return ((data ?? []) as unknown as PackFileRow[]).map(rowToPackFile);
}

function localOrderView(o: LocalOrder, asBuyer: boolean): Order {
  const s = localStore();
  const who = (id: string | null) => {
    const p = id ? s.profiles.get(id) : undefined;
    return p ? { username: p.username, displayName: p.displayName } : null;
  };
  const pack = o.packId ? s.packs.get(o.packId) : undefined;
  return {
    id: o.id,
    kind: o.kind,
    title: o.title,
    amountCents: o.amountCents,
    feeBps: o.feeBps,
    platformFeeCents: o.platformFeeCents,
    creatorPayoutCents: o.creatorPayoutCents,
    status: o.status,
    licenseKey: asBuyer ? o.licenseKey : "",
    createdAt: o.createdAt,
    paidAt: o.paidAt,
    pack: pack ? { id: pack.id, slug: pack.slug, title: pack.title } : null,
    commissionId: o.commissionId,
    buyer: who(o.buyerId),
    creator: who(o.creatorId),
  };
}

const ORDER_COLUMNS = `id, kind, title, amount_cents, fee_bps, platform_fee_cents, creator_payout_cents, status, license_key, created_at, paid_at, commission_id,
  pack:packs ( id, slug, title ),
  buyer:profiles!orders_buyer_id_fkey ( username, display_name ),
  creator:profiles!orders_creator_id_fkey ( username, display_name )`;

interface OrderRow {
  id: string;
  kind: OrderKind;
  title: string;
  amount_cents: number;
  fee_bps: number;
  platform_fee_cents: number;
  creator_payout_cents: number;
  status: OrderStatus;
  license_key: string;
  created_at: string;
  paid_at: string | null;
  commission_id: string | null;
  pack: { id: string; slug: string; title: string } | null;
  buyer: { username: string; display_name: string } | null;
  creator: { username: string; display_name: string } | null;
}

const rowToOrder = (r: OrderRow, asBuyer: boolean): Order => ({
  id: r.id,
  kind: r.kind,
  title: r.title,
  amountCents: r.amount_cents,
  feeBps: r.fee_bps,
  platformFeeCents: r.platform_fee_cents,
  creatorPayoutCents: r.creator_payout_cents,
  status: r.status,
  licenseKey: asBuyer ? r.license_key : "",
  createdAt: r.created_at,
  paidAt: r.paid_at,
  pack: r.pack,
  commissionId: r.commission_id,
  buyer: r.buyer ? { username: r.buyer.username, displayName: r.buyer.display_name } : null,
  creator: r.creator ? { username: r.creator.username, displayName: r.creator.display_name } : null,
});

export async function listOrders(userId: string, side: "buyer" | "creator"): Promise<Order[]> {
  if (local()) {
    return [...localStore().orders.values()]
      .filter((o) => (side === "buyer" ? o.buyerId : o.creatorId) === userId && o.status !== "pending" && o.status !== "expired")
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((o) => localOrderView(o, side === "buyer"));
  }
  const client = await createSupabaseServerClient();
  if (!client) return [];
  const { data } = await client
    .from("orders")
    .select(ORDER_COLUMNS)
    .eq(side === "buyer" ? "buyer_id" : "creator_id", userId)
    .in("status", ["paid", "refunded", "failed", "disputed"])
    .order("created_at", { ascending: false })
    .limit(200);
  return ((data ?? []) as unknown as OrderRow[]).map((r) => rowToOrder(r, side === "buyer"));
}

export async function getPayoutStatus(userId: string): Promise<PayoutStatus> {
  if (local()) {
    const p = localStore().payouts.get(userId);
    return { connected: !!p, chargesEnabled: !!p?.chargesEnabled, payoutsEnabled: !!p?.payoutsEnabled, detailsSubmitted: !!p?.detailsSubmitted };
  }
  const client = await createSupabaseServerClient();
  const { data } = (await client?.from("payout_accounts").select("charges_enabled, payouts_enabled, details_submitted").eq("user_id", userId).maybeSingle()) ?? { data: null };
  return { connected: !!data, chargesEnabled: data?.charges_enabled === true, payoutsEnabled: data?.payouts_enabled === true, detailsSubmitted: data?.details_submitted === true };
}

export async function getCreatorPlan(userId: string): Promise<CreatorPlan> {
  if (local()) {
    const { stripeCustomerId: _c, ...plan } = localPlan(userId);
    return plan;
  }
  const client = await createSupabaseServerClient();
  const { data } = (await client?.from("creator_plans").select("plan, status, current_period_end, stripe_customer_id").eq("user_id", userId).maybeSingle()) ?? { data: null };
  const plan = (data?.plan as "free" | "pro" | undefined) ?? "free";
  const status = (data?.status as CreatorPlan["status"] | undefined) ?? "inactive";
  return { plan, status, currentPeriodEnd: data?.current_period_end ?? null, isPro: plan === "pro" && (status === "active" || status === "trialing"), hasBillingAccount: !!data?.stripe_customer_id };
}

/** Public: does this creator have Creator Pro (profile badge)? */
export async function isProCreator(userId: string): Promise<boolean> {
  if (local()) return isLocalPro(userId);
  const client = await createSupabasePublicClient();
  if (!client) return false;
  const { data } = await client.rpc("is_pro", { p_user_id: userId });
  return data === true;
}

/** Does this signed-in user own a paid copy of the pack? */
export async function ownsPack(userId: string, packId: string): Promise<boolean> {
  if (local()) {
    return [...localStore().orders.values()].some((o) => o.kind === "pack" && o.buyerId === userId && o.packId === packId && o.status === "paid");
  }
  const client = await createSupabaseServerClient();
  const { data } = (await client?.rpc("owns_pack_purchase", { p_pack_id: packId })) ?? { data: false };
  return data === true;
}

/** Local mirror of the pack visibility rule for the download route. */
export function localPackVisible(packId: string, creatorId: string): boolean {
  return !isLocallyHidden("pack", packId, creatorId);
}
