import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { getSupabasePublicConfig } from "@/lib/env";

/**
 * Refreshes the Supabase auth session cookie on each request (Server
 * Components can't write cookies). No-op when Supabase isn't configured.
 */
export async function middleware(request: NextRequest) {
  const config = getSupabasePublicConfig();
  if (!config) return NextResponse.next();
  const { url, key } = config;

  let response = NextResponse.next({ request });
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (toSet) => {
        toSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        toSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });
  // Touching getUser() refreshes an expiring token.
  await supabase.auth.getUser();
  return response;
}

export const config = {
  // Skip static assets, images, seed media, and the health check.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg|icons/|seed/|api/health|api/local-media).*)"],
};
