import { SEED_PEAKS } from "./peaks";
import { EMPTY_GAME_AUDIO, type ExploreProject } from "../types";
import { SEED_CREATORS, SEED_PROJECTS, seedCoverPath, seedDisplayBpm } from "./data";

/** Seed data shaped exactly like what the Supabase query returns. */
export function getSeedExploreProjects(): ExploreProject[] {
  const creators = new Map(SEED_CREATORS.map((c) => [c.id, c]));
  return SEED_PROJECTS.map((p) => {
    const c = creators.get(p.creatorId)!;
    return {
      id: p.id,
      slug: p.slug,
      title: p.title,
      description: p.description,
      category: p.category,
      genres: p.genres,
      bpm: seedDisplayBpm(p),
      aiDisclosure: p.aiDisclosure,
      coverImageUrl: seedCoverPath(p.slug),
      createdAt: p.createdAt,
      playsCount: p.playsCount,
      creator: { id: c.id, username: c.username, displayName: c.displayName, roles: c.roles },
      audio: p.audio.map((a) => ({
        id: `${p.id}:${a.variant}`,
        variant: a.variant,
        label: a.label,
        url: `/seed/audio/${p.slug}-${a.variant}.mp3`,
        mimeType: "audio/mpeg",
        durationSeconds: a.durationSeconds,
        peaks: SEED_PEAKS[`/seed/audio/${p.slug}-${a.variant}.mp3`] ?? null,
      })),
      credits: p.credits.map((cr) => ({
        creditedName: cr.name,
        roleLabel: cr.role,
        creditedUsername: cr.creatorId ? creators.get(cr.creatorId)?.username : undefined,
      })),
      gameAudio: { ...EMPTY_GAME_AUDIO, ...p.gameAudio },
      stemCount: p.stems?.length ?? 0,
    };
  });
}
