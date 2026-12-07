"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { getBackendMode } from "@/lib/backend";
import { getSiteUrl } from "@/lib/env";
import { safeNext } from "@/lib/auth/redirect";
import { fieldErrors, signInSchema, signUpSchema } from "@/lib/auth/schemas";
import {
  LOCAL_SESSION_COOKIE,
  LOCAL_SESSION_TTL_SECONDS,
  createSessionToken,
  localSignIn,
  localSignUp,
} from "@/lib/auth/local";
import { limiter } from "@/lib/rate-limit";
import { SEED_CREATORS } from "@/lib/seed/data";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface AuthFormState {
  status: "idle" | "error" | "confirm-email";
  message?: string;
  fieldErrors?: Record<string, string>;
  /** Echo non-secret values so the form keeps them after an error. */
  values?: Record<string, string>;
}

const NOT_CONNECTED: AuthFormState = {
  status: "error",
  message: "Accounts aren't connected on this deployment yet. Add the Supabase keys (see CLAUDE.md §9).",
};

/**
 * App-level throttle on auth attempts per IP (Supabase Auth also rate-limits).
 * Skipped for the in-memory demo backend, which only runs locally and in E2E.
 */
async function authThrottled(kind: "signin" | "signup"): Promise<boolean> {
  if (getBackendMode() === "local") return false;
  return !limiter("auth").check(`${kind}:${await clientKey()}`).allowed;
}

async function clientKey(): Promise<string> {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "local";
}

async function setLocalSession(userId: string) {
  (await cookies()).set(LOCAL_SESSION_COOKIE, createSessionToken(userId), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production" && process.env.AUXDROP_LOCAL_DEMO !== "1",
    path: "/",
    maxAge: LOCAL_SESSION_TTL_SECONDS,
  });
}

function str(fd: FormData, key: string): string {
  const v = fd.get(key);
  return typeof v === "string" ? v : "";
}

export async function signInAction(_prev: AuthFormState, fd: FormData): Promise<AuthFormState> {
  const next = safeNext(str(fd, "next"));
  const values = { email: str(fd, "email") };
  const parsed = signInSchema.safeParse({ email: str(fd, "email"), password: str(fd, "password") });
  if (!parsed.success) return { status: "error", fieldErrors: fieldErrors(parsed.error), values };
  if (await authThrottled("signin")) {
    return { status: "error", message: "Too many attempts. Wait a few minutes and try again.", values };
  }

  const mode = getBackendMode();
  if (mode === "none") return NOT_CONNECTED;
  if (mode === "local") {
    const r = localSignIn(parsed.data);
    if (!r.ok) return { status: "error", message: r.error, values };
    await setLocalSession(r.user.id);
    redirect(next);
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) return NOT_CONNECTED;
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) {
    const msg = /confirm/i.test(error.message)
      ? "Confirm your email first. Check your inbox for the link."
      : "Email or password is incorrect.";
    return { status: "error", message: msg, values };
  }
  redirect(next);
}

export async function signUpAction(_prev: AuthFormState, fd: FormData): Promise<AuthFormState> {
  const next = safeNext(str(fd, "next"));
  const values = { email: str(fd, "email"), username: str(fd, "username"), displayName: str(fd, "displayName") };
  const parsed = signUpSchema.safeParse({
    displayName: str(fd, "displayName"),
    username: str(fd, "username"),
    email: str(fd, "email"),
    password: str(fd, "password"),
  });
  if (!parsed.success) return { status: "error", fieldErrors: fieldErrors(parsed.error), values };
  if (await authThrottled("signup")) {
    return { status: "error", message: "Too many attempts. Wait a few minutes and try again.", values };
  }

  const mode = getBackendMode();
  if (mode === "none") return NOT_CONNECTED;
  if (mode === "local") {
    const r = localSignUp(parsed.data, SEED_CREATORS.map((c) => c.username));
    if (!r.ok) return { status: "error", message: r.field ? undefined : r.error, fieldErrors: r.field ? { [r.field]: r.error } : undefined, values };
    await setLocalSession(r.user.id);
    redirect(next);
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) return NOT_CONNECTED;

  const { data: available } = await supabase.rpc("username_available", { p_username: parsed.data.username });
  if (available === false) return { status: "error", fieldErrors: { username: "That username is taken" }, values };

  const origin = (await headers()).get("origin") ?? getSiteUrl();
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      data: { username: parsed.data.username, display_name: parsed.data.displayName },
      emailRedirectTo: `${origin}/auth/callback?next=${encodeURIComponent(next)}`,
    },
  });
  if (error) {
    if (/already registered|already exists/i.test(error.message)) {
      return { status: "error", fieldErrors: { email: "An account with this email already exists. Sign in instead." }, values };
    }
    if (/password/i.test(error.message)) return { status: "error", fieldErrors: { password: error.message }, values };
    console.error("[auth] signUp failed:", error.message);
    return { status: "error", message: "Couldn't create your account. Please try again.", values };
  }
  // Email confirmation on (Supabase default): no session until the link is clicked.
  if (!data.session) {
    return {
      status: "confirm-email",
      message: `We sent a confirmation link to ${parsed.data.email}. It brings you straight back here.`,
    };
  }
  redirect(next);
}

export async function signOutAction(fd: FormData): Promise<void> {
  const next = safeNext(str(fd, "next"));
  const mode = getBackendMode();
  if (mode === "local") {
    (await cookies()).delete(LOCAL_SESSION_COOKIE);
  } else if (mode === "supabase") {
    const supabase = await createSupabaseServerClient();
    await supabase?.auth.signOut();
  }
  redirect(next);
}
