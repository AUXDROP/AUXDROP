import { NextResponse, type NextRequest } from "next/server";
import { getBackendMode } from "@/lib/backend";
import { localStore, objectKey } from "@/lib/local/store";

export const dynamic = "force-dynamic";

/** Serves local demo uploads (BackendMode "local" only), with Range support for audio seeking. */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ bucket: string; path: string[] }> },
) {
  if (getBackendMode() !== "local") return new NextResponse("Not found", { status: 404 });
  const { bucket, path } = await params;
  // pack-files is private (like the Supabase bucket): downloads go through /api/packs/[slug]/download.
  if (bucket === "pack-files") return new NextResponse("Not found", { status: 404 });
  const obj = localStore().objects.get(objectKey(bucket, path.map(decodeURIComponent).join("/")));
  if (!obj) return new NextResponse("Not found", { status: 404 });

  const size = obj.bytes.byteLength;
  const baseHeaders = {
    "Content-Type": obj.contentType,
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, max-age=60",
    "X-Content-Type-Options": "nosniff",
  };
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get("range") ?? "");
  if (range && (range[1] || range[2])) {
    let start = range[1] ? Number(range[1]) : size - Number(range[2]);
    let end = range[1] && range[2] ? Number(range[2]) : size - 1;
    start = Math.max(0, start);
    end = Math.min(size - 1, end);
    if (start > end) return new NextResponse(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    return new NextResponse(Buffer.from(obj.bytes.subarray(start, end + 1)), {
      status: 206,
      headers: { ...baseHeaders, "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": String(end - start + 1) },
    });
  }
  return new NextResponse(Buffer.from(obj.bytes), { headers: { ...baseHeaders, "Content-Length": String(size) } });
}
