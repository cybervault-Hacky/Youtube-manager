import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Marks the current async execution as a SYSTEM pass — the background
 * scheduler interval or the CRON_SECRET-protected cron endpoint. There is no
 * user session (no cookies) on these paths, so the cookie-backed client
 * cannot authenticate; inside the store {@link getDb} hands out the
 * service-role client instead.
 *
 * SECURITY: the service-role key bypasses RLS, so it is only ever used here,
 * on the server, for callers that pass an explicit `user_id` to every query
 * (the engine's whole surface is `runTick(userId)` — enumeration included).
 * Interactive request handlers never enter this store and keep RLS.
 */
export const systemPass = new AsyncLocalStorage<boolean>();

/**
 * Server-side database client:
 *  - inside a system pass → service-role client (throws a clear error when
 *    SUPABASE_SERVICE_ROLE_KEY is missing — surfaced honestly as a 503 by
 *    the cron endpoint / a warning by the interval scheduler);
 *  - otherwise → the cookie-backed client carrying the caller's JWT, so Row
 *    Level Security applies (returns null when Supabase env is unset).
 */
export async function getDb() {
  if (systemPass.getStore()) return createAdminClient();
  return createClient();
}
