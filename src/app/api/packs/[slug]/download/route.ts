import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { getSiteUrl } from "@/lib/env";
import { limiter } from "@/lib/rate-limit";
import { PACKAGE_TARGETS, buildLayout, type PackageTarget } from "@/lib/packaging/layouts";
import { zipStream } from "@/lib/packaging/zip";
import { sha256OfStream } from "@/lib/packaging/stream-hash";
import { loadPackDownload } from "@/lib/pack-files/download";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
// Streams up to a 2 GB pack; Vercel Fluid compute allows up to 300 s.
export const maxDuration = 300;

/**
 * Downloads for the pack's owner, admins, and buyers with a paid order:
 *   ?target=unity|unreal|godot|fmod|wwise|wav -> streamed .zip (engine layout)
 *   ?file=<id> -> one WAV
 * The bucket is private; every request re-checks access.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const user = await getCurrentUser();
  const { slug } = await params;
  if (!user) return NextResponse.redirect(new URL(`/auth?next=${encodeURIComponent(`/packs/${slug}`)}`, request.url));
  if (!/^[a-z0-9-]{1,100}$/.test(slug)) return new NextResponse("Not found", { status: 404 });
  if (!limiter("download").check(`download:${user.id}`).allowed) {
    return new NextResponse("Too many downloads. Try again in an hour.", { status: 429 });
  }

  const dl = await loadPackDownload(user, slug);
  if (!dl) return new NextResponse("Not found", { status: 404 });
  if (!dl.allowed) return new NextResponse("Buy this pack to download it.", { status: 403 });
  if (dl.files.length === 0) return new NextResponse("This pack has no files yet.", { status: 404 });

  const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
  const fileId = request.nextUrl.searchParams.get("file");
  if (fileId) {
    const f = dl.files.find((x) => x.id === fileId);
    if (!f) return new NextResponse("Not found", { status: 404 });
    const signed = await dl.signedUrl(f.storagePath, `${f.displayName.replace(/[^\w .-]+/g, "")}.wav`);
    if (signed) return NextResponse.redirect(signed, { headers });
    const bytes = await dl.read(f.storagePath);
    return new NextResponse(Buffer.from(bytes), {
      headers: { ...headers, "Content-Type": "audio/wav", "Content-Disposition": `attachment; filename="${f.displayName.replace(/[^\w .-]+/g, "")}.wav"` },
    });
  }

  const target = request.nextUrl.searchParams.get("target") ?? "wav";
  if (!(PACKAGE_TARGETS as readonly string[]).includes(target)) return new NextResponse("Unknown layout", { status: 400 });
  const layout = buildLayout(target as PackageTarget, { ...dl.pack, order: dl.order, siteUrl: getSiteUrl() }, dl.files);
  const byId = new Map(dl.files.map((f) => [f.id, f]));
  const enc = new TextEncoder();
  // Deterministic archive (fixed timestamps) with a SHA256SUMS.txt of every entry inside.
  const build = () =>
    zipStream(
      layout.entries.map((e) => ({
        path: e.path,
        data: "text" in e ? async () => enc.encode(e.text) : () => dl.read(byId.get(e.fileId)!.storagePath),
      })),
      { checksumsPath: `${layout.root}/SHA256SUMS.txt` },
    );
  // ?checksum=1: the SHA-256 of the whole .zip this buyer gets for this layout (`sha256sum -c` format).
  if (request.nextUrl.searchParams.get("checksum") === "1") {
    const hash = await sha256OfStream(build());
    return new NextResponse(`${hash}  ${layout.root}.zip\n`, { headers: { ...headers, "Content-Type": "text/plain; charset=utf-8" } });
  }
  const stream = build();
  return new NextResponse(stream, {
    headers: { ...headers, "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${layout.root}.zip"` },
  });
}
