import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { getSupabaseConfig } from "./config";

/**
 * Cookie-backed Supabase client for Server Components, Route Handlers and
 * Server Actions. Session tokens live in httpOnly cookies managed by
 * @supabase/ssr; every query issued through this client runs with the
 * caller's JWT, so Row Level Security applies to all reads and writes.
 *
 * Returns null when Supabase env vars are not configured (dev/preview).
 */
export async function createClient() {
  const config = getSupabaseConfig();
  if (!config) return null;

  const cookieStore = await cookies();

  return createServerClient(config.url, config.anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options)
          );
        } catch {
          // Called from a Server Component — middleware/proxy refreshes instead.
        }
      },
    },
  });
}
