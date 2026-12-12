import { notFound } from "next/navigation";
import { getAdminContext } from "@/lib/moderation/backend-for-user";
import { getBackendMode } from "@/lib/backend";
import { processingEnv } from "@/lib/processing/config";
import { storageEnv } from "@/lib/storage/config";
import { storageOverview, type StorageOverview } from "@/lib/storage/migrate-supabase";
import { StorageActionButton } from "@/components/admin/StorageActions";
import { backfillAction, migrateBatchAction } from "./actions";

export const dynamic = "force-dynamic";

function Stat({ label, value }: { label: string; value: number | string | null }) {
  return (
    <div className="rounded-md border border-ax-border bg-ax-dark px-3 py-2">
      <p className="text-xs text-ax-muted">{label}</p>
      <p className="tabular font-display text-lg font-semibold">{value ?? "–"}</p>
    </div>
  );
}

/** Storage backend status, Supabase → R2 copy, and FFmpeg worker backfill. */
export default async function AdminStoragePage() {
  if (!(await getAdminContext())) notFound();
  const env = storageEnv();
  const worker = processingEnv();
  let overview: StorageOverview | null = null;
  if (getBackendMode() === "supabase") overview = await storageOverview().catch(() => null);

  return (
    <section aria-labelledby="st-h" className="flex flex-col gap-6" data-testid="admin-storage">
      <div>
        <h2 id="st-h" className="font-display text-lg font-semibold">Storage &amp; processing</h2>
        <p className="mt-1 text-sm text-ax-silver">
          New pack files go to <strong data-testid="storage-active">{env.active === "r2" ? "Cloudflare R2" : "Supabase Storage"}</strong>.
          R2 credentials: {env.r2 ? "set" : "not set"}. Public preview URL: {env.r2PublicUrl ? "set" : "not set"}. FFmpeg worker:{" "}
          <span data-testid="worker-status">{worker ? "configured" : "off"}</span>.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="Pack files on Supabase" value={overview?.packFiles?.supabase ?? null} />
        <Stat label="Pack files on R2" value={overview?.packFiles?.r2 ?? null} />
        <Stat label="Previews on Supabase" value={overview?.previews?.supabase ?? null} />
        <Stat label="Previews on R2" value={overview?.previews?.r2 ?? null} />
        {(["queued", "processing", "done", "failed"] as const).map((s) => (
          <Stat key={s} label={`Jobs ${s}`} value={overview?.jobs?.[s] ?? null} />
        ))}
      </div>

      <div className="flex flex-col gap-2 rounded-lg border border-ax-border p-4">
        <h3 className="font-semibold">Copy files to R2</h3>
        <p className="text-sm text-ax-silver">
          Copies the next 10 files, checks each copy&apos;s size on R2, then points the row at R2. The Supabase copy is kept. Run it until it says nothing is left.
        </p>
        <StorageActionButton label="Copy next 10 to R2" action={migrateBatchAction} disabled={!env.r2} testId="storage-migrate" />
      </div>

      <div className="flex flex-col gap-2 rounded-lg border border-ax-border p-4">
        <h3 className="font-semibold">Process audio</h3>
        <p className="text-sm text-ax-silver">
          Queues up to 25 project tracks without a loudness-normalized preview (and pack files without a loudness reading) for the FFmpeg worker, and retries stuck jobs.
        </p>
        <StorageActionButton label="Queue unprocessed audio" action={backfillAction} disabled={!worker} testId="processing-backfill" />
      </div>
    </section>
  );
}
