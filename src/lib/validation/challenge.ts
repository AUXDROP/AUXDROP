/**
 * Challenge entry + portfolio promotion schemas, shared by the forms (client)
 * and the server actions. The database repeats the limits as CHECKs.
 */
import { z } from "zod";
import { MAX_AUDIO_BYTES, MAX_AUDIO_SECONDS, MAX_IMAGE_BYTES } from "./audio";
import { aiDisclosureSchema } from "./project";
import { publishMetadataSchema } from "./publish";

export const prepareEntrySchema = z.object({
  challengeId: z.string().uuid(),
  audio: z.object({
    name: z.string().min(1).max(255),
    type: z.string().max(100),
    size: z.number().int().positive().max(MAX_AUDIO_BYTES, "Audio files must be 25 MB or smaller."),
    durationSeconds: z.number().positive().max(MAX_AUDIO_SECONDS, "Audio must be 10 minutes or shorter."),
  }),
});

export const entryMetadataSchema = z.object({
  title: z.string().trim().min(1, "Add a title").max(120),
  notes: z.string().trim().max(2000).default(""),
  aiDisclosure: aiDisclosureSchema,
  /** Optional label shown on the player (e.g. "Final Mix"). */
  audioLabel: z
    .string()
    .trim()
    .max(40, "40 characters max")
    .nullable()
    .default(null)
    .transform((l) => (l ? l : null)),
});
export type EntryMetadata = z.infer<typeof entryMetadataSchema>;

export const submitEntrySchema = z.object({
  challengeId: z.string().uuid(),
  audioPath: z.string().min(1).max(300),
  metadata: entryMetadataSchema,
});

export const prepareArtworkSchema = z.object({
  projectId: z.string().uuid(),
  artwork: z.object({
    name: z.string().min(1).max(255),
    type: z.string().max(100),
    size: z.number().int().positive().max(MAX_IMAGE_BYTES, "Artwork must be 5 MB or smaller."),
  }),
});

/** Promotion reuses the publish metadata, minus the AI disclosure (it always comes from the entry). */
export const promoteMetadataSchema = publishMetadataSchema.omit({ aiDisclosure: true });
export type PromoteMetadata = z.infer<typeof promoteMetadataSchema>;

export const promoteEntrySchema = z.object({
  submissionId: z.string().uuid(),
  projectId: z.string().uuid(),
  artworkPath: z.string().min(1).max(300),
  metadata: promoteMetadataSchema,
});
