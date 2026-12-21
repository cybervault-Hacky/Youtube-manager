import "server-only";
import { NextResponse } from "next/server";

interface Bucket {
  count: number;
  resetAt: number;
}

/**
 * In-memory fixed-window rate limiter for the auth endpoints.
 *
 * LIMITATIONS (documented in README → "Rate limiting"):
 *  - State lives in THIS server process only: it resets on restart and is
 *    not shared between instances. In multi-instance hosting each instance
 *    enforces the limit independently, and a per-IP attacker can spread
 *    requests across instances — treat this as an inner layer and keep an
 *    outer one (platform/edge rate limiting, CDN rules, or Supabase
 *    GoTrue's built-in auth rate limits).
 *  - Buckets are keyed by `scope + client IP` and swept when the map grows
 *    past a bound, so memory stays flat under IP churn.
 *
 * Tunables (positive integers, verified by tests/auth-rate-limit.test.mjs):
 *  - AUTH_RATE_LIMIT_MAX       — allowed requests per window (default 20)
 *  - AUTH_RATE_LIMIT_WINDOW_MS — window length in ms (default 60000)
 */
const buckets = new Map<string, Bucket>();
const SWEEP_AT = 1000;

function positiveEnv(name: string, fallback: number): number {
  const raw = Number(process.env[name] ?? "");
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : fallback;
}

/**
 * Best-effort client identity: first `X-Forwarded-For` hop (set by the
 * platform proxy), else `X-Real-IP`, else `"local"` for direct requests.
 */
export function clientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  const first = forwarded?.split(",")[0]?.trim();
  if (first) return first;
  const real = req.headers.get("x-real-ip")?.trim();
  if (real) return real;
  return "local";
}

export interface RateLimitVerdict {
  allowed: boolean;
  retryAfterSeconds: number;
}

/**
 * Counts one request against `scope` + client IP and reports whether it is
 * allowed. EVERY request counts (valid or not) and the check runs before
 * any credential or email handling, so responses never reveal whether an
 * address exists. Separate scopes keep login, register and the existing
 * password-reset throttle from interfering with each other.
 */
export function consumeRateLimit(scope: string, req: Request): RateLimitVerdict {
  const max = positiveEnv("AUTH_RATE_LIMIT_MAX", 20);
  const windowMs = positiveEnv("AUTH_RATE_LIMIT_WINDOW_MS", 60_000);
  const now = Date.now();
  const key = `${scope}:${clientIp(req)}`;

  if (buckets.size >= SWEEP_AT) {
    for (const [k, b] of buckets) {
      if (b.resetAt <= now) buckets.delete(k);
    }
  }

  let bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    bucket = { count: 0, resetAt: now + windowMs };
    buckets.set(key, bucket);
  }
  bucket.count += 1;

  if (bucket.count > max) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
    };
  }
  return { allowed: true, retryAfterSeconds: 0 };
}

/**
 * Generic 429 with a Retry-After header. The message never mentions the
 * email/account that was attempted (no enumeration via throttling).
 */
export function tooManyAttempts(retryAfterSeconds: number): NextResponse {
  return NextResponse.json(
    {
      error: `Too many attempts. Please wait ${retryAfterSeconds} second${
        retryAfterSeconds === 1 ? "" : "s"
      } and try again.`,
    },
    { status: 429, headers: { "Retry-After": String(retryAfterSeconds) } }
  );
}
