import { NextResponse } from "next/server";
import { recordActivity, notify } from "@/lib/db/activity";
import { ensureProfile } from "@/lib/db/queries";
import { createClient } from "@/lib/supabase/server";
import { getSiteUrl, isSupabaseConfigured } from "@/lib/supabase/config";
import { fail, handleApiError, readJson } from "@/lib/api";
import { consumeRateLimit, tooManyAttempts } from "@/lib/auth/rate-limit";
import { validateRegister } from "@/lib/validation";

/** POST /api/auth/register — Supabase Auth email/password sign-up. */
export async function POST(req: Request): Promise<NextResponse> {
  try {
    // Separate scope from login so a login burst never blocks sign-ups
    // (and vice versa). Checked before any email handling — a throttled
    // response says nothing about whether the address exists.
    const rate = consumeRateLimit("register", req);
    if (!rate.allowed) return tooManyAttempts(rate.retryAfterSeconds);

    if (!isSupabaseConfigured()) {
      return fail(
        503,
        "Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in .env.local."
      );
    }

    const body = await readJson<{
      name?: string;
      email?: string;
      password?: string;
      confirm?: string;
      acceptTerms?: boolean;
    }>(req);

    const { ok: valid, errors } = validateRegister(body);
    if (!valid) return fail(400, "Please fix the highlighted fields.", errors);

    const supabase = await createClient();
    if (!supabase) return fail(503, "Supabase is not configured.");

    const { data, error } = await supabase.auth.signUp({
      email: body.email!.trim().toLowerCase(),
      password: body.password!,
      options: {
        data: { name: body.name!.trim() },
        emailRedirectTo: `${getSiteUrl()}/auth/callback?next=/dashboard`,
      },
    });

    if (error) {
      if (/already.?registered|user_already_exists/i.test(error.message)) {
        return fail(409, "An account with that email already exists.", {
          email: "This email is already registered. Try signing in instead.",
        });
      }
      if (error.code === "user_already_exists") {
        return fail(409, "An account with that email already exists.", {
          email: "This email is already registered. Try signing in instead.",
        });
      }
      return fail(400, error.message);
    }

    const user = data.user;

    // Existing email with confirmations enabled returns a shadow user.
    if (user && Array.isArray(user.identities) && user.identities.length === 0) {
      return fail(409, "An account with that email already exists.", {
        email: "This email is already registered. Try signing in instead.",
      });
    }

    // Email confirmations enabled → no session yet.
    if (!data.session) {
      return NextResponse.json(
        {
          needsEmailConfirmation: true,
          message: "Check your email to confirm your account, then sign in.",
        },
        { status: 201 }
      );
    }

    await ensureProfile({
      id: user!.id,
      email: user!.email!,
      name: body.name!.trim(),
    });
    await recordActivity(user!.id, "account.register", "Account created", user!.email!);
    await notify(user!.id, {
      type: "welcome",
      title: "Welcome to AI YouTube Manager 🎉",
      body: "Connect your first channel and add an AI API key to start managing comments.",
      href: "/dashboard/channels",
    });

    return NextResponse.json(
      { user: { id: user!.id, name: body.name!.trim(), email: user!.email } },
      { status: 201 }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
