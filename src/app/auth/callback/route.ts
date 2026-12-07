import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { safeNext } from "@/lib/auth/redirect";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Landing route for Supabase email links (sign-up confirmation, magic links).
 * Handles both PKCE (?code=) and token-hash (?token_hash=&type=) links, then
 * sends the user back to ?next=. Add <site>/auth/callback to the Supabase
 * Redirect URLs allow-list (CLAUDE.md §9).
 */
export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const next = safeNext(url.searchParams.get("next"));
  const supabase = await createSupabaseServerClient();
  if (!supabase) return NextResponse.redirect(new URL(next, url.origin));

  const code = url.searchParams.get("code");
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type") as EmailOtpType | null;

  const { error } = code
    ? await supabase.auth.exchangeCodeForSession(code)
    : tokenHash && type
      ? await supabase.auth.verifyOtp({ token_hash: tokenHash, type })
      : { error: new Error("Missing code") };

  if (error) {
    const back = new URL("/auth", url.origin);
    back.searchParams.set("next", next);
    back.searchParams.set("error", "link");
    return NextResponse.redirect(back);
  }
  return NextResponse.redirect(new URL(next, url.origin));
}
