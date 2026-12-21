import { NextResponse } from "next/server";
import { recordActivity } from "@/lib/db/activity";
import { ensureProfile } from "@/lib/db/queries";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { fail, handleApiError, readJson } from "@/lib/api";
import { consumeRateLimit, tooManyAttempts } from "@/lib/auth/rate-limit";
import { validateLogin } from "@/lib/validation";

/** POST /api/auth/login — Supabase Auth password sign-in. */
export async function POST(req: Request): Promise<NextResponse> {
  try {
    // Throttle first: counts every attempt per client, runs before any
    // credential/email handling, and answers generically (no enumeration).
    const rate = consumeRateLimit("login", req);
    if (!rate.allowed) return tooManyAttempts(rate.retryAfterSeconds);

    if (!isSupabaseConfigured()) {
      return fail(
        503,
        "Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in .env.local."
      );
    }

    const body = await readJson<{ email?: string; password?: string }>(req);
    const { ok: valid, errors } = validateLogin(body);
    if (!valid) return fail(400, "Please fix the highlighted fields.", errors);

    const supabase = await createClient();
    if (!supabase) return fail(503, "Supabase is not configured.");

    const { data, error } = await supabase.auth.signInWithPassword({
      email: body.email!.trim().toLowerCase(),
      password: body.password!,
    });

    if (error || !data.session || !data.user) {
      return fail(401, "Incorrect email or password.", {
        password: "Incorrect email or password.",
      });
    }

    await ensureProfile({
      id: data.user.id,
      email: data.user.email ?? body.email!.trim().toLowerCase(),
      name: (data.user.user_metadata?.name as string) ?? "",
    });
    await recordActivity(data.user.id, "account.login", "Signed in", data.user.email);

    return NextResponse.json({
      user: {
        id: data.user.id,
        name: (data.user.user_metadata?.name as string) ?? "",
        email: data.user.email,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
