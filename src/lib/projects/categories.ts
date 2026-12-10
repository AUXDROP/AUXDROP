import { PROJECT_CATEGORIES, type ProjectCategory } from "../types";

/**
 * Maps any stored category onto the current list. Rows written before the
 * game-audio migration (beat_production, sound_design, ...) get the same
 * mapping the migration applies, so a page never shows a blank label if the
 * app is deployed before the database is migrated.
 */
const LEGACY: Record<string, ProjectCategory> = {
  sound_design: "sfx",
  mixing_mastering: "implementation",
  film_game_audio: "game_music",
  beat_production: "game_music",
  vocals: "game_music",
  session: "game_music",
};

export function normalizeCategory(value: string): ProjectCategory {
  return (PROJECT_CATEGORIES as readonly string[]).includes(value) ? (value as ProjectCategory) : (LEGACY[value] ?? "sfx");
}
