import type { NextConfig } from "next";

/*
 * Accept unprefixed public names (SUPABASE_URL, SUPABASE_ANON_KEY /
 * SUPABASE_PUBLISHABLE_KEY, SITE_URL) by copying them onto the NEXT_PUBLIC_
 * names before Next inlines NEXT_PUBLIC_* into the browser bundle. Only public
 * values are aliased: SUPABASE_SERVICE_ROLE_KEY / SUPABASE_SECRET_KEY stay
 * server-only and must never get a NEXT_PUBLIC_ name.
 */
const PUBLIC_ALIASES: [target: string, ...sources: string[]][] = [
  ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_URL"],
  ["NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "SUPABASE_PUBLISHABLE_KEY"],
  ["NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_ANON_KEY"],
  ["NEXT_PUBLIC_SITE_URL", "SITE_URL"],
];
for (const [target, ...sources] of PUBLIC_ALIASES) {
  if (process.env[target]?.trim()) continue;
  const value = sources.map((s) => process.env[s]?.trim()).find(Boolean);
  if (value) process.env[target] = value;
}

const supabaseHost = (() => {
  try {
    return process.env.NEXT_PUBLIC_SUPABASE_URL ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname : undefined;
  } catch {
    console.warn("[next.config] Supabase URL is not a valid URL; remote images disabled.");
    return undefined;
  }
})();

const nextConfig: NextConfig = {
  reactStrictMode: true,
  images: {
    // Seed artwork is local SVG; uploaded artwork will come from Supabase Storage.
    dangerouslyAllowSVG: true,
    contentDispositionType: "attachment",
    contentSecurityPolicy: "default-src 'self'; script-src 'none'; sandbox;",
    remotePatterns: supabaseHost
      ? [{ protocol: "https", hostname: supabaseHost, pathname: "/storage/v1/object/public/**" }]
      : [],
    // The Playwright build (AUXDROP_LOCAL_DEMO=1, never set on Vercel) serves images as-is.
    // On busy CI runners Next's built-in optimizer sometimes never answers one image
    // size, and because it shares one in-flight job per image, every later page that
    // needs that size never fires "load". Vercel production uses its own optimizer.
    unoptimized: process.env.AUXDROP_LOCAL_DEMO === "1",
  },
};

export default nextConfig;
