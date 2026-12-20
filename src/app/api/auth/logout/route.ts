import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { handleApiError } from "@/lib/api";

/** POST /api/auth/logout — revokes the session and clears auth cookies. */
export async function POST(): Promise<NextResponse> {
  try {
    if (!isSupabaseConfigured()) return NextResponse.json({ ok: true });
    const supabase = await createClient();
    if (!supabase) return NextResponse.json({ ok: true });

    // signOut revokes the refresh token server-side and clears cookies via setAll.
    const { error } = await supabase.auth.signOut();
    if (error && error.message !== "session_not_found" && error.message !== "Auth session missing!") {
      console.warn("[auth/logout]", error.message);
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
