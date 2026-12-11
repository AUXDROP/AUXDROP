import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { limiter } from "../rate-limit";
import { friendlyPackError, type PackBackend } from "./service";

/** Supabase PackBackend: runs as the signed-in user, so RLS and save_pack()'s checks apply. */
export function createSupabasePackBackend(client: SupabaseClient, userId: string): PackBackend {
  return {
    userId,
    checkRateLimit: () => limiter("pack").check(`pack:${userId}`).allowed,
    async ownPublishedProjects(ids) {
      const { data } = await client
        .from("projects")
        .select("id, cover_image_path")
        .in("id", ids)
        .eq("creator_id", userId)
        .eq("is_published", true);
      return (data ?? []).map((r) => ({ id: r.id as string, coverImagePath: r.cover_image_path as string }));
    },
    async findOwnPack(id) {
      const { data } = await client.from("packs").select("id, slug").eq("id", id).eq("creator_id", userId).maybeSingle();
      return data ? { id: data.id as string, slug: data.slug as string } : null;
    },
    async slugTaken(slug) {
      // Hidden or unpublished packs by others are invisible to RLS; the unique index is the backstop.
      const { data } = await client.from("packs").select("id").eq("slug", slug).maybeSingle();
      return !!data;
    },
    async savePack(row) {
      const { data, error } = await client.rpc("save_pack", { p: row });
      if (error || !data) {
        if (error) console.error("[pack] save failed:", error.message);
        return { ok: false, error: friendlyPackError(error?.message) };
      }
      return { ok: true, slug: (data as { slug: string }).slug };
    },
    async deletePack(id) {
      const { error } = await client.from("packs").delete().eq("id", id).eq("creator_id", userId);
      if (error) return { ok: false, error: "Deleting the pack failed. Please try again." };
      return { ok: true };
    },
  };
}
