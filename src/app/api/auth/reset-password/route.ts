import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getSiteUrl, isSupabaseConfigured } from "@/lib/supabase/config";
import { fail, handleApiError, readJson } from "@/lib/api";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * POST /api/auth/reset-password — sends Supabase's password recovery email.
 * Always answers generically so addresses cannot be enumerated.
 */
export async function POST(req: Request): Promise<NextResponse> {
  try {
    if (!isSupabaseConfigured()) {
      return fail(
        503,
        "Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in .env.local."
      );
    }

    const body = await readJson<{ email?: string }>(req);
    const email = (body.email ?? "").trim().toLowerCase();
    if (!EMAIL_RE.test(email)) {
      return fail(400, "Enter a valid email address.", {
        email: "Enter a valid email address.",
      });
    }

    const supabase = await createClient();
    if (!supabase) return fail(503, "Supabase is not configured.");

    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${getSiteUrl()}/reset-password`,
    });

    if (error) {
      if (error.code === "over_email_send_rate_limit") {
        return fail(429, "Too many reset requests. Wait a minute and try again.");
      }
      // Network/config failures should be visible; anything else stays generic.
      if (/fetch|network|ENOTFOUND|ECONNREFUSED/i.test(error.message)) {
        return fail(503, "Could not reach the authentication service. Try again shortly.");
      }
      console.warn("[auth/reset-password]", error.message);
    }

    return NextResponse.json({
      ok: true,
      message: "If an account exists for that email, a recovery link is on its way.",
    });
  } catch (err) {
    return handleApiError(err);
  }
}
