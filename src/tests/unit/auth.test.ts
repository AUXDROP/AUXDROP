import { beforeEach, describe, expect, it } from "vitest";
import { authUrl, safeNext } from "@/lib/auth/redirect";
import { signUpSchema, usernameSchema } from "@/lib/auth/schemas";
import {
  createSessionToken,
  hashPassword,
  localSessionUser,
  localSignIn,
  localSignUp,
  verifyPassword,
  verifySessionToken,
  LOCAL_SESSION_TTL_SECONDS,
} from "@/lib/auth/local";
import { resetLocalStore } from "@/lib/local/store";
import { getBackendMode } from "@/lib/backend";

describe("?next= redirect sanitising", () => {
  it("keeps same-site paths with their query and hash", () => {
    expect(safeNext("/publish")).toBe("/publish");
    expect(safeNext("/challenges?tab=open#rules")).toBe("/challenges?tab=open#rules");
    expect(safeNext("/u/nightshift")).toBe("/u/nightshift");
  });
  it.each([
    "https://evil.com",
    "//evil.com",
    "/\\evil.com",
    "/\t/evil.com",
    "javascript:alert(1)",
    "evil.com",
    "",
    "/auth",
    "/auth?next=/publish",
  ])("falls back to / for %j", (raw) => {
    expect(safeNext(raw)).toBe("/");
  });
  it("handles non-strings and custom fallbacks", () => {
    expect(safeNext(undefined)).toBe("/");
    expect(safeNext(["/publish"], "/explore")).toBe("/explore");
  });
  it("builds /auth links that round-trip the target", () => {
    expect(authUrl("/publish")).toBe("/auth?next=%2Fpublish");
    expect(authUrl("/publish", "signup")).toBe("/auth?mode=signup&next=%2Fpublish");
    expect(authUrl("https://evil.com")).toBe("/auth?next=%2F");
  });
});

describe("sign-up validation", () => {
  it("lowercases usernames and enforces the DB pattern", () => {
    expect(usernameSchema.parse(" Beat.Smith ")).toBe("beat.smith");
    for (const bad of ["ab", "-dash", "has space", "x".repeat(31), "émile"]) {
      expect(usernameSchema.safeParse(bad).success).toBe(false);
    }
  });
  it("blocks reserved handles", () => {
    expect(usernameSchema.safeParse("admin").success).toBe(false);
    expect(usernameSchema.safeParse("publish").success).toBe(false);
  });
  it("requires an 8+ character password and a valid email", () => {
    const ok = { displayName: "Ada", username: "ada", email: "ada@example.com", password: "longenough" };
    expect(signUpSchema.safeParse(ok).success).toBe(true);
    expect(signUpSchema.safeParse({ ...ok, password: "short" }).success).toBe(false);
    expect(signUpSchema.safeParse({ ...ok, email: "nope" }).success).toBe(false);
  });
});

describe("backend selection", () => {
  it("uses Supabase when URL + publishable (or legacy anon) key are set", () => {
    expect(getBackendMode({ NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x", NODE_ENV: "production" } as NodeJS.ProcessEnv)).toBe("supabase");
    expect(getBackendMode({ NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co", NEXT_PUBLIC_SUPABASE_ANON_KEY: "eyJ", NODE_ENV: "production" } as NodeJS.ProcessEnv)).toBe("supabase");
  });
  it("never enables the in-memory demo on a production build unless explicitly asked", () => {
    expect(getBackendMode({ NODE_ENV: "production" } as NodeJS.ProcessEnv)).toBe("none");
    expect(getBackendMode({ NODE_ENV: "production", AUXDROP_LOCAL_DEMO: "1" } as NodeJS.ProcessEnv)).toBe("local");
    expect(getBackendMode({ NODE_ENV: "development" } as NodeJS.ProcessEnv)).toBe("local");
  });
});

describe("local demo auth", () => {
  beforeEach(() => resetLocalStore());

  it("hashes passwords with a per-user salt", () => {
    const a = hashPassword("correct horse");
    const b = hashPassword("correct horse");
    expect(a).not.toBe(b);
    expect(verifyPassword("correct horse", a)).toBe(true);
    expect(verifyPassword("wrong", a)).toBe(false);
    expect(verifyPassword("x", "garbage")).toBe(false);
  });

  it("signs up, signs in, and rejects duplicates without leaking which field was wrong on sign-in", () => {
    const r = localSignUp({ displayName: "Ada", username: "ada", email: "ada@example.com", password: "password1" });
    expect(r.ok).toBe(true);
    expect(localSignUp({ displayName: "A2", username: "ada2", email: "ada@example.com", password: "password1" })).toMatchObject({ ok: false, field: "email" });
    expect(localSignUp({ displayName: "A3", username: "ada", email: "other@example.com", password: "password1" })).toMatchObject({ ok: false, field: "username" });
    expect(localSignUp({ displayName: "N", username: "nightshift", email: "n@example.com", password: "password1" }, ["nightshift"])).toMatchObject({ ok: false, field: "username" });

    expect(localSignIn({ email: "ada@example.com", password: "password1" }).ok).toBe(true);
    const wrongPw = localSignIn({ email: "ada@example.com", password: "nope" });
    const noUser = localSignIn({ email: "ghost@example.com", password: "nope" });
    expect(wrongPw).toEqual(noUser);
  });

  it("issues session tokens that can't be forged, swapped, or used after expiry", () => {
    const r = localSignUp({ displayName: "Ada", username: "ada", email: "ada@example.com", password: "password1" });
    if (!r.ok) throw new Error("sign-up failed");
    const token = createSessionToken(r.user.id);
    expect(verifySessionToken(token)).toBe(r.user.id);
    expect(localSessionUser(verifySessionToken(token))).toMatchObject({ username: "ada", email: "ada@example.com" });

    const [, exp, mac] = token.split(".");
    expect(verifySessionToken(`00000000-0000-4000-a000-000000000001.${exp}.${mac}`)).toBeNull();
    expect(verifySessionToken(`${r.user.id}.${Number(exp) + 999}.${mac}`)).toBeNull();
    expect(verifySessionToken(token, Date.now() + (LOCAL_SESSION_TTL_SECONDS + 5) * 1000)).toBeNull();
    expect(verifySessionToken(undefined)).toBeNull();
    expect(verifySessionToken("a.b")).toBeNull();
  });
});
