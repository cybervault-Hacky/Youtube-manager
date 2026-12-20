import { NextResponse } from "next/server";
import { recordActivity, notify } from "@/lib/db/activity";
import { ensureProfile } from "@/lib/db/queries";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { fail, handleApiError } from "@/lib/api";

const DEMO_EMAIL = "demo@ai-youtube-manager.app";
const DEMO_PASSWORD = "demo-dashboard-2026";

/**
 * Creates (once) and signs in to a demo account through REAL Supabase Auth —
 * a genuine signUp/signInWithPassword call, a genuine session cookie. There is
 * no mock auth path in this application.
 */
export async function POST(): Promise<NextResponse> {
  try {
    if (!isSupabaseConfigured()) {
      return fail(
        503,
        "Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in .env.local."
      );
    }
    const supabase = await createClient();
    if (!supabase) return fail(503, "Supabase is not configured.");

    const signIn = await supabase.auth.signInWithPassword({
      email: DEMO_EMAIL,
      password: DEMO_PASSWORD,
    });

    let demoUserId: string | null = signIn.data.user?.id ?? null;
    let created = false;

    if (!demoUserId) {
      const signUp = await supabase.auth.signUp({
        email: DEMO_EMAIL,
        password: DEMO_PASSWORD,
        options: { data: { name: "Demo Creator" } },
      });
      if (signUp.error) return fail(400, signUp.error.message);
      if (!signUp.data.session || !signUp.data.user) {
        return fail(
          503,
          "The demo account needs email confirmations to be enabled=false on your Supabase project, or register a normal account."
        );
      }
      demoUserId = signUp.data.user.id;
      created = true;
      await ensureProfile({ id: demoUserId, email: DEMO_EMAIL, name: "Demo Creator" });
      await recordActivity(demoUserId, "account.register", "Demo account created", DEMO_EMAIL);
      await notify(demoUserId, {
        type: "welcome",
        title: "Welcome to your demo workspace",
        body: "This workspace uses clearly-labelled sample comments. Connect a real channel to go live.",
        href: "/dashboard/channels",
      });
    }

    await ensureProfile({ id: demoUserId, email: DEMO_EMAIL, name: "Demo Creator" });
    if (!created) {
      await recordActivity(demoUserId, "account.login", "Signed in (demo)", DEMO_EMAIL);
    }

    return NextResponse.json({
      user: { id: demoUserId, name: "Demo Creator", email: DEMO_EMAIL },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
