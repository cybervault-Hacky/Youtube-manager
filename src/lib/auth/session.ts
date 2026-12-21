import "server-only";
import { NextResponse } from "next/server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { ensureProfile, getProfile } from "@/lib/db/queries";
import type { User } from "@/lib/db/types";

/**
 * Server-side authorization helpers built on Supabase Auth.
 *
 * `getUser()` validates the JWT against the Supabase Auth server (not just a
 * decoded cookie), so these checks are safe to rely on for access control.
 */

export type { User };

/** Returns the signed-in user's profile, or null. */
export async function getAuthUser(): Promise<User | null> {
  if (!isSupabaseConfigured()) return null;
  const supabase = await createClient();
  if (!supabase) return null;

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !user.email) return null;

  const profile = await getProfile(user.id);
  if (profile) return profile;
  return ensureProfile({ id: user.id, email: user.email, name: (user.user_metadata?.name as string) ?? "" });
}

/** Page guard: redirects to /login when there is no valid session. */
export async function requirePageUser(): Promise<User> {
  if (!isSupabaseConfigured()) redirect("/login?setup=1");
  const user = await getAuthUser();
  if (!user) redirect("/login");
  return user;
}

/** API guard: returns the user or a 401/503 response. */
export async function requireApiUser(): Promise<User | NextResponse> {
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      {
        error:
          "Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.",
      },
      { status: 503 }
    );
  }
  const user = await getAuthUser();
  if (!user) {
    return NextResponse.json({ error: "You need to sign in to do that." }, { status: 401 });
  }
  return user;
}

export function isUser(value: User | NextResponse): value is User {
  return !(value instanceof NextResponse);
}
