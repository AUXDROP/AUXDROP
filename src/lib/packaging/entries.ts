/**
 * Turns a layout into zip entries: generated text, the creator's WAVs (read
 * one at a time when the zip writer reaches them), and the .unitypackage,
 * streamed as gzipped tar so its WAVs never sit in memory together.
 */
import type { LayoutEntry } from "./common";
import { unityTarMembers } from "./unity";
import { tarGzChunks } from "./tar";
import { ZIP_EPOCH, type ZipEntry } from "./zip";

/** Fixed tar mtime (seconds) so packages are byte-identical on every download. */
export const TAR_MTIME = Math.floor(ZIP_EPOCH.getTime() / 1000);

export function layoutZipEntries(entries: LayoutEntry[], read: (fileId: string) => Promise<Uint8Array>): ZipEntry[] {
  const enc = new TextEncoder();
  return entries.map((e): ZipEntry => {
    if ("text" in e) return { path: e.path, data: async () => enc.encode(e.text) };
    if ("fileId" in e) return { path: e.path, data: () => read(e.fileId) };
    const members = unityTarMembers(e.unityPackage).map(({ name, source }) => ({
      name,
      data: "text" in source ? async () => enc.encode(source.text) : () => read(source.fileId),
    }));
    return { path: e.path, stream: () => tarGzChunks(members, TAR_MTIME) };
  });
}
