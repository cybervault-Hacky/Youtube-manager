/**
 * Supabase environment access.
 *
 * NEXT_PUBLIC_* values are safe to expose to the browser (publishable key).
 * The service-role key is read exclusively from server-only modules.
 */

export interface SupabaseConfig {
  url: string;
  anonKey: string;
}

function clean(value: string | undefined): string | undefined {
  const v = value?.trim();
  if (!v) return undefined;
  // Unconfigured placeholder values from .env.example must not count as real.
  if (/your[-_].*supabase|replace[-_]?me|placeholder/i.test(v)) return undefined;
  return v;
}

export function getSupabaseConfig(): SupabaseConfig | null {
  const url = clean(process.env.NEXT_PUBLIC_SUPABASE_URL)?.replace(/\/$/, "");
  const anonKey = clean(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
  if (!url || !anonKey) return null;
  return { url, anonKey };
}

export function isSupabaseConfigured(): boolean {
  return getSupabaseConfig() !== null;
}

/** Server-only service role credentials. Returns null when not configured. */
export function getServiceRoleConfig(): { url: string; serviceRoleKey: string } | null {
  const url = clean(process.env.NEXT_PUBLIC_SUPABASE_URL)?.replace(/\/$/, "");
  const serviceRoleKey = clean(process.env.SUPABASE_SERVICE_ROLE_KEY);
  if (!url || !serviceRoleKey) return null;
  return { url, serviceRoleKey };
}

/** Public origin of this deployment (OAuth redirects, email links). */
export function getSiteUrl(): string {
  return (process.env.SITE_URL || process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").replace(
    /\/$/,
    ""
  );
}
