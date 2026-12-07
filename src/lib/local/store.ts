/**
 * In-memory backend used when Supabase is not configured (BackendMode "local").
 * Lets the full auth → publish → project → profile flow run in local dev and in
 * the Playwright suite without credentials. Data lives in server memory and is
 * lost on restart. Never used when Supabase keys are present.
 */
import { randomBytes } from "node:crypto";
import type { AiDisclosure, AudioVariant, CreatorRole, ExternalLink, ProjectCategory } from "../types";

export interface LocalUser {
  id: string;
  email: string;
  passwordHash: string;
  createdAt: string;
}

export interface LocalProfile {
  id: string;
  username: string;
  displayName: string;
  bio: string;
  location: string | null;
  roles: CreatorRole[];
  externalLinks: ExternalLink[];
  /** Storage paths in project-artwork (same rule as profiles.avatar_url / banner_url). */
  avatarPath?: string | null;
  bannerPath?: string | null;
  createdAt: string;
}

export interface LocalAudio {
  id: string;
  /** Defaults to project-audio; promoted challenge entries reuse challenge-audio. */
  bucket?: "project-audio" | "challenge-audio";
  variant: AudioVariant;
  label: string;
  storagePath: string;
  mimeType: string;
  fileSizeBytes: number;
  durationSeconds: number;
}

export interface LocalProject {
  id: string;
  creatorId: string;
  slug: string;
  title: string;
  description: string;
  productionNotes: string;
  category: ProjectCategory;
  genres: string[];
  bpm: number | null;
  aiDisclosure: AiDisclosure;
  coverImagePath: string;
  externalLinks: ExternalLink[];
  daw: string | null;
  createdAt: string;
  playsCount: number;
  sourceSubmissionId?: string | null;
  audio: LocalAudio[];
  credits: { creditedName: string; roleLabel: string; creditedUsername?: string }[];
}

export interface LocalSubmission {
  id: string;
  challengeId: string;
  creatorId: string;
  title: string;
  notes: string;
  aiDisclosure: AiDisclosure;
  audioStoragePath: string;
  mimeType: string;
  fileSizeBytes: number;
  durationSeconds: number;
  audioLabel: string | null;
  promotedProjectId: string | null;
  createdAt: string;
}

export interface LocalObject {
  bytes: Uint8Array;
  contentType: string;
  ownerId: string;
  createdAt: number;
}

export interface LocalUploadLogEntry {
  userId: string;
  bucket: string;
  path: string;
  createdAt: number;
}

export interface LocalStore {
  secret: string;
  users: Map<string, LocalUser>;
  profiles: Map<string, LocalProfile>;
  projects: Map<string, LocalProject>;
  submissions: Map<string, LocalSubmission>;
  objects: Map<string, LocalObject>;
  uploadLog: LocalUploadLogEntry[];
}

/** Hard cap on bytes held in memory across all local uploads. */
export const LOCAL_STORAGE_BUDGET_BYTES = 512 * 1024 * 1024;

const KEY = Symbol.for("auxdrop.localStore");
type G = typeof globalThis & { [KEY]?: LocalStore };

export function localStore(): LocalStore {
  const g = globalThis as G;
  if (!g[KEY]) {
    g[KEY] = {
      secret: process.env.AUXDROP_LOCAL_SESSION_SECRET || randomBytes(32).toString("hex"),
      users: new Map(),
      profiles: new Map(),
      projects: new Map(),
      submissions: new Map(),
      objects: new Map(),
      uploadLog: [],
    };
  }
  return g[KEY]!;
}

/** Test helper: wipe all local data (keeps the session secret). */
export function resetLocalStore(): void {
  const s = localStore();
  s.users.clear();
  s.profiles.clear();
  s.projects.clear();
  s.submissions.clear();
  s.objects.clear();
  s.uploadLog.length = 0;
}

export const objectKey = (bucket: string, path: string) => `${bucket}:${path}`;

export function localObjectUrl(bucket: string, path: string): string {
  return `/api/local-media/${bucket}/${path.split("/").map(encodeURIComponent).join("/")}`;
}

export function localBytesUsed(): number {
  let total = 0;
  for (const o of localStore().objects.values()) total += o.bytes.byteLength;
  return total;
}
