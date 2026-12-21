import { NextResponse } from "next/server";
import { recordActivity, notify } from "@/lib/db/activity";
import { ensureProfile, listNotifications } from "@/lib/db/queries";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";

function safeNext(value: string | null): string {
  if (value && value.startsWith("/") && !value.startsWith("//")) return value;
  return "/dashboard";
}

function redirectTo(path: string): NextResponse {
  return new NextResponse(null, { status: 307, headers: { Location: path } });
}

/**
 * GET /auth/callback — OAuth/PKCE landing route.
 * Exchanges the one-time `code` for a session (cookies set server-side),
 * then continues to the requested page.
 */
export async function GET(req: Request): Promise<NextResponse> {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const oauthError = url.searchParams.get("error");
  const next = safeNext(url.searchParams.get("next"));

  if (oauthError) {
    const detail =
      oauthError === "access_denied" ? "access_denied" : "oauth";
    return redirectTo(`/login?error=${detail}`);
  }
  if (!code) return redirectTo("/login?error=oauth");
  if (!isSupabaseConfigured()) return redirectTo("/login?setup=1");

  const supabase = await createClient();
  if (!supabase) return redirectTo("/login?setup=1");

  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error || !data.session || !data.user) {
    console.warn("[auth/callback]", error?.message ?? "no session");
    return redirectTo("/login?error=oauth");
  }

  const profile = await ensureProfile({
    id: data.user.id,
    email: data.user.email ?? "",
    name: (data.user.user_metadata?.name as string) ?? "",
  });

  if (profile && (await listNotifications(data.user.id)).length === 0) {
    await notify(data.user.id, {
      type: "welcome",
      title: "Welcome to AI YouTube Manager 🎉",
      body: "Connect your first channel and add an AI API key to start managing comments.",
      href: "/dashboard/channels",
    });
  }
  await recordActivity(data.user.id, "account.login", "Signed in", data.user.email);

  return redirectTo(next);
}
