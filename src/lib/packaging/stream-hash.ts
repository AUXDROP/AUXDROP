import { createHash } from "node:crypto";

/** SHA-256 of a whole stream (the archive checksum), read once and discarded. Server only. */
export async function sha256OfStream(stream: ReadableStream<Uint8Array>): Promise<string> {
  const h = createHash("sha256");
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    h.update(value);
  }
  return h.digest("hex");
}
