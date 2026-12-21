import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getSiteUrl, isSupabaseConfigured } from "@/lib/supabase/config";

/**
 * GET /api/auth/google — starts the Google sign-in flow through Supabase
 * Auth (PKCE). Returns a 302 to Supabase's /authorize endpoint; the browser
 * lands back on /auth/callback with a one-time code.
 *
 * Google provider credentials live in Supabase (Authentication → Providers),
 * never in this codebase.
 */
export async function GET(req: Request): Promise<NextResponse> {
  if (!isSupabaseConfigured()) {
    return NextResponse.redirect(new URL("/login?setup=1", req.url));
  }

  const supabase = await createClient();
  if (!supabase) return NextResponse.redirect(new URL("/login?setup=1", req.url));

  const url = new URL(req.url);
  const next = url.searchParams.get("next");
  const safeNext =
    next && next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: `${getSiteUrl()}/auth/callback?next=${encodeURIComponent(safeNext)}`,
    },
  });

  if (error || !data.url) {
    console.warn("[auth/google]", error?.message ?? "no authorize url");
    return NextResponse.redirect(new URL("/login?error=oauth", req.url));
  }

  return NextResponse.redirect(data.url);
}
