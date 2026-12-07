/**
 * Sanitises the ?next= target used after sign-in/sign-up. Only same-site
 * relative paths are allowed, so /auth can never be used as an open redirect.
 */
export function safeNext(raw: unknown, fallback = "/"): string {
  if (typeof raw !== "string") return fallback;
  const next = raw.trim();
  if (!next.startsWith("/")) return fallback;
  // "//evil.com" and "/\evil.com" are protocol-relative in browsers.
  if (next.startsWith("//") || next.startsWith("/\\")) return fallback;
  // Control characters (tabs/newlines are stripped by URL parsers, which can turn "/\t/evil" into "//evil").
  if (/[\u0000-\u001f\u007f]/.test(next)) return fallback;
  // Never bounce back into the auth page itself.
  if (next === "/auth" || next.startsWith("/auth?") || next.startsWith("/auth/")) return fallback;
  try {
    const u = new URL(next, "https://auxdrop.invalid");
    if (u.origin !== "https://auxdrop.invalid") return fallback;
    return `${u.pathname}${u.search}${u.hash}`;
  } catch {
    return fallback;
  }
}

/** Builds /auth?next=... for a page that requires sign-in. */
export function authUrl(next: string, mode: "signin" | "signup" = "signin"): string {
  const qs = new URLSearchParams();
  if (mode === "signup") qs.set("mode", "signup");
  qs.set("next", safeNext(next));
  return `/auth?${qs.toString()}`;
}
