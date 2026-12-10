/**
 * Local demo auth (BackendMode "local" only): scrypt password hashes and an
 * HMAC-signed session cookie. Supabase Auth replaces all of this when keys are set.
 */
import { createHmac, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import { localStore } from "../local/store";
import type { SessionUser } from "../types";
import type { SignInInput, SignUpInput } from "./schemas";

export const LOCAL_SESSION_COOKIE = "ax_local_session";
export const LOCAL_SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 32);
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, saltHex, hashHex] = stored.split("$");
  if (scheme !== "scrypt" || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = scryptSync(password, Buffer.from(saltHex, "hex"), expected.length);
  return timingSafeEqual(actual, expected);
}

function sign(payload: string, secret = localStore().secret): string {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

export function createSessionToken(userId: string, nowMs = Date.now()): string {
  const exp = Math.floor(nowMs / 1000) + LOCAL_SESSION_TTL_SECONDS;
  const payload = `${userId}.${exp}`;
  return `${payload}.${sign(payload)}`;
}

/** Returns the user id when the token is authentic and unexpired. */
export function verifySessionToken(token: string | undefined, nowMs = Date.now()): string | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [userId, expStr, mac] = parts as [string, string, string];
  const expected = sign(`${userId}.${expStr}`);
  const a = Buffer.from(mac);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  if (!/^\d+$/.test(expStr) || Number(expStr) * 1000 < nowMs) return null;
  return localStore().users.has(userId) ? userId : null;
}

export function localSessionUser(userId: string | null): SessionUser | null {
  if (!userId) return null;
  const s = localStore();
  const u = s.users.get(userId);
  const p = s.profiles.get(userId);
  if (!u || !p) return null;
  return { id: u.id, email: u.email, username: p.username, displayName: p.displayName };
}

export type AuthResult =
  | { ok: true; user: SessionUser }
  | { ok: false; error: string; field?: string };

export function localUsernameTaken(username: string, seedUsernames: string[] = []): boolean {
  if (seedUsernames.includes(username)) return true;
  for (const p of localStore().profiles.values()) if (p.username === username) return true;
  return false;
}

export function localSignUp(input: SignUpInput, seedUsernames: string[] = []): AuthResult {
  const s = localStore();
  for (const u of s.users.values()) {
    if (u.email === input.email) return { ok: false, field: "email", error: "An account with this email already exists. Sign in instead." };
  }
  if (localUsernameTaken(input.username, seedUsernames)) {
    return { ok: false, field: "username", error: "That username is taken" };
  }
  const id = randomUUID();
  const now = new Date().toISOString();
  s.users.set(id, { id, email: input.email, passwordHash: hashPassword(input.password), createdAt: now });
  s.profiles.set(id, {
    id,
    username: input.username,
    displayName: input.displayName,
    bio: "",
    location: null,
    roles: [],
    externalLinks: [],
    openToWork: false,
    createdAt: now,
  });
  return { ok: true, user: localSessionUser(id)! };
}

export function localSignIn(input: SignInInput): AuthResult {
  const s = localStore();
  const user = [...s.users.values()].find((u) => u.email === input.email);
  // Same message for unknown email and wrong password (no account enumeration).
  if (!user || !verifyPassword(input.password, user.passwordHash)) {
    return { ok: false, error: "Email or password is incorrect." };
  }
  return { ok: true, user: localSessionUser(user.id)! };
}
