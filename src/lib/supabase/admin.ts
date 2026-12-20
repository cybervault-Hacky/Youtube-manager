import "server-only";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { getServiceRoleConfig } from "./config";

/**
 * Admin client authenticated with the service-role key.
 *
 * SECURITY: this module imports `server-only` — any attempt to bundle it into
 * client-side code fails the build. The service-role key bypasses Row Level
 * Security, so it is used strictly for account deletion (auth.admin) on the
 * server. Never log the key, never return it from an API response.
 */
export function createAdminClient() {
  const config = getServiceRoleConfig();
  if (!config) {
    throw new Error(
      "SUPABASE_SERVICE_ROLE_KEY is not configured on the server. This operation requires it."
    );
  }
  return createSupabaseClient(config.url, config.serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}
