"use client";
import { createBrowserClient } from "@supabase/ssr";
import { getSupabasePublicConfig } from "../env";

/** Browser Supabase client (publishable key only). Null when Supabase is not configured. */
export function createSupabaseBrowserClient() {
  const cfg = getSupabasePublicConfig();
  return cfg ? createBrowserClient(cfg.url, cfg.key) : null;
}
