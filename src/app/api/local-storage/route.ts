import { NextResponse, type NextRequest } from "next/server";
import { getBackendMode } from "@/lib/backend";
import { putLocalObject, verifyLocalUploadToken } from "@/lib/publish/local-backend";
import { AUDIO_MIME_TYPES, IMAGE_MIME_TYPES } from "@/lib/validation/audio";

export const dynamic = "force-dynamic";

const ALLOWED: Record<string, readonly string[]> = {
  "project-artwork": IMAGE_MIME_TYPES,
  "project-audio": AUDIO_MIME_TYPES,
  "challenge-audio": AUDIO_MIME_TYPES,
  "pack-files": ["audio/wav", "audio/x-wav"],
};

/**
 * Local demo stand-in for a Supabase signed upload URL (BackendMode "local"
 * only). Enforces the same bucket MIME + size limits Storage does.
 */
export async function PUT(request: NextRequest) {
  if (getBackendMode() !== "local") return NextResponse.json({ error: "Not found" }, { status: 404 });
  const bucket = request.nextUrl.searchParams.get("bucket") ?? "";
  const path = request.nextUrl.searchParams.get("path") ?? "";
  const token = request.nextUrl.searchParams.get("token") ?? "";
  const grant = verifyLocalUploadToken(token, bucket, path);
  if (!grant || !ALLOWED[bucket]) return NextResponse.json({ error: "Invalid upload token" }, { status: 403 });

  const contentType = (request.headers.get("content-type") ?? "").split(";")[0]!.trim();
  if (!ALLOWED[bucket]!.includes(contentType)) {
    return NextResponse.json({ error: "mime type not supported" }, { status: 415 });
  }
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > grant.maxBytes) return NextResponse.json({ error: "Payload too large" }, { status: 413 });

  // Read with a running cap so a missing/false Content-Length can't exceed the limit.
  const reader = request.body?.getReader();
  if (!reader) return NextResponse.json({ error: "Empty body" }, { status: 400 });
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > grant.maxBytes) {
      await reader.cancel();
      return NextResponse.json({ error: "Payload too large" }, { status: 413 });
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    bytes.set(c, off);
    off += c.byteLength;
  }
  try {
    putLocalObject(bucket, path, bytes, contentType, grant.uid);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 507 });
  }
  return NextResponse.json({ path });
}
