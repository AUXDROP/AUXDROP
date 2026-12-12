import "server-only";
import { getBackendMode, hasSupabaseSecretKey } from "../backend";
import { createSupabaseAdminClient } from "../supabase/admin";
import { isLocallyHidden, localStore } from "../local/store";
import { isLocalAdminUsername } from "../moderation/local-backend";
import { ENGINE_TARGETS, LICENSE_TYPES, type EngineTarget, type LicenseType, type PackDeliverable, type PackFile, type SessionUser } from "../types";
import type { LayoutPack } from "../packaging/layouts";
import { PACK_FILE_COLUMNS, rowToPackFile, type PackFileRow } from "./rows";
import { localPackFileBytes, localPackFiles } from "./local-backend";
import { PACK_FILES_BUCKET } from "./service";
import { storageEnv } from "../storage/config";
import { objectStore } from "../storage/objects";

export interface PackDownload {
  pack: Omit<LayoutPack, "order" | "siteUrl">;
  files: (PackFile & { storagePath: string })[];
  order: LayoutPack["order"];
  /** Owner, admin, or a buyer with a paid order (and the pack isn't hidden, unless owner/admin). */
  allowed: boolean;
  read(path: string): Promise<Uint8Array>;
  /** A short-lived signed URL for one file, or null where files are served inline (local). */
  signedUrl(path: string, downloadName: string): Promise<string | null>;
}

const licenseOf = (v: string): LicenseType => ((LICENSE_TYPES as readonly string[]).includes(v) ? (v as LicenseType) : "custom");

export async function loadPackDownload(user: SessionUser, slug: string): Promise<PackDownload | null> {
  const mode = getBackendMode();
  if (mode === "local") {
    const s = localStore();
    const p = [...s.packs.values()].find((x) => x.slug === slug);
    if (!p) return null;
    const isOwner = p.creatorId === user.id;
    const admin = isLocalAdminUsername(user.username);
    const order = [...s.orders.values()].find((o) => o.kind === "pack" && o.packId === p.id && o.buyerId === user.id && o.status === "paid");
    const hidden = isLocallyHidden("pack", p.id, p.creatorId);
    const files = localPackFiles(p.id).map((f) => ({ ...f, storagePath: s.packFiles.get(f.id)!.storagePath }));
    return {
      pack: {
        id: p.id,
        slug: p.slug,
        title: p.title,
        creatorUsername: s.profiles.get(p.creatorId)?.username ?? "creator",
        licenseType: p.licenseType,
        licenseNotes: p.licenseNotes,
        deliverables: p.deliverables,
      },
      files,
      order: order ? { licenseKey: order.licenseKey, buyerName: user.displayName, paidAt: order.paidAt } : null,
      allowed: isOwner || admin || (!!order && !hidden),
      read: async (path) => localPackFileBytes(path) ?? new Uint8Array(),
      signedUrl: async () => null,
    };
  }
  if (mode !== "supabase" || !hasSupabaseSecretKey()) return null;

  const admin = createSupabaseAdminClient();
  const { data: p } = await admin
    .from("packs")
    .select(
      "id, slug, title, creator_id, license_type, license_notes, is_published, hidden_at, creator:profiles!packs_creator_id_fkey ( username, hidden_at ), deliverables:pack_deliverables ( id, target, engine_version, includes, tested_on )",
    )
    .eq("slug", slug)
    .maybeSingle();
  if (!p) return null;
  const creator = p.creator as unknown as { username: string; hidden_at: string | null } | null;
  const isOwner = p.creator_id === user.id;
  const [{ data: adminRow }, { data: order }, { data: fileRows }] = await Promise.all([
    admin.from("admin_users").select("user_id").eq("user_id", user.id).maybeSingle(),
    admin.from("orders").select("license_key, paid_at").eq("kind", "pack").eq("pack_id", p.id).eq("buyer_id", user.id).eq("status", "paid").maybeSingle(),
    admin.from("pack_files").select(PACK_FILE_COLUMNS).eq("pack_id", p.id).order("sort_order"),
  ]);
  const visible = p.is_published === true && !p.hidden_at && !creator?.hidden_at;
  const deliverables: PackDeliverable[] = ((p.deliverables ?? []) as { id: string; target: string; engine_version: string; includes: string; tested_on: string }[])
    .filter((d) => (ENGINE_TARGETS as readonly string[]).includes(d.target))
    .map((d) => ({ id: d.id, target: d.target as EngineTarget, engineVersion: d.engine_version, includes: d.includes, testedOn: d.tested_on }));
  const files = ((fileRows ?? []) as unknown as PackFileRow[]).map(rowToPackFile);
  // Each file is read from the store its row names (Supabase or R2).
  const env = storageEnv();
  const storeFor = (path: string) => objectStore(files.find((f) => f.storagePath === path)?.storageBackend ?? "supabase", env);
  return {
    pack: {
      id: p.id as string,
      slug: p.slug as string,
      title: p.title as string,
      creatorUsername: creator?.username ?? "creator",
      licenseType: licenseOf(p.license_type as string),
      licenseNotes: (p.license_notes as string) ?? "",
      deliverables,
    },
    files,
    order: order ? { licenseKey: order.license_key as string, buyerName: user.displayName, paidAt: (order.paid_at as string | null) ?? null } : null,
    allowed: isOwner || !!adminRow || (!!order && visible),
    read: (path) => storeFor(path).read(PACK_FILES_BUCKET, path),
    signedUrl: (path, downloadName) => storeFor(path).signedUrl(PACK_FILES_BUCKET, path, 300, downloadName),
  };
}
