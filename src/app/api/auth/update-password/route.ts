import { NextResponse } from "next/server";
import { recordActivity } from "@/lib/db/activity";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { fail, handleApiError, readJson } from "@/lib/api";

/**
 * POST /api/auth/update-password
 *
 * Requires an active session (either a signed-in user changing their password
 * with `currentPassword`, or a recovery session from the reset email with
 * `password` only). Supabase Auth performs the actual credential update.
 */
export async function POST(req: Request): Promise<NextResponse> {
  try {
    if (!isSupabaseConfigured()) return fail(503, "Supabase is not configured.");

    const body = await readJson<{ password?: string; currentPassword?: string }>(req);
    const password = body.password ?? "";

    const hasLetter = /[a-zA-Z]/.test(password);
    const hasDigit = /\d/.test(password);
    if (password.length < 8) {
      return fail(400, "Password too short.", {
        password: "Use at least 8 characters.",
      });
    }
    if (!hasLetter || !hasDigit) {
      return fail(400, "Password too weak.", {
        password: "Include at least one letter and one number.",
      });
    }

    const supabase = await createClient();
    if (!supabase) return fail(503, "Supabase is not configured.");

    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return fail(401, "Your session expired. Request a new reset link.");

    // When changing from settings, re-verify the current password first.
    if (body.currentPassword) {
      const verify = await supabase.auth.signInWithPassword({
        email: user.email!,
        password: body.currentPassword,
      });
      if (verify.error) {
        return fail(400, "Current password is incorrect.", {
          currentPassword: "Current password is incorrect.",
        });
      }
    }

    const { error } = await supabase.auth.updateUser({ password });
    if (error) {
      if (/same as old|different from the old/i.test(error.message)) {
        return fail(400, "Choose a password different from your current one.", {
          password: "Choose a password different from your current one.",
        });
      }
      return fail(400, error.message, { password: error.message });
    }

    await recordActivity(user.id, "account.update", "Password changed");
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
