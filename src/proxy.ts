import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseConfig } from "@/lib/supabase/config";

/**
 * Session refresh + route protection.
 *
 * Runs before every matched request: refreshes expired Supabase session
 * cookies, keeps authenticated users out of /login and /register, and blocks
 * unauthenticated access to /dashboard.
 *
 * NOTE: this is defense-in-depth. Every dashboard page and API route also
 * performs its own server-side `getUser()` authorization check.
 */

const PUBLIC_AUTH_PATHS = ["/login", "/register", "/forgot-password"];

function isPublicAuthPath(pathname: string): boolean {
  return PUBLIC_AUTH_PATHS.some((p) => pathname === p);
}

export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const config = getSupabaseConfig();

  let response = NextResponse.next({ request });

  // Not configured: keep the marketing site browsable, but never let anyone
  // into the dashboard with a broken auth backend.
  if (!config) {
    if (pathname.startsWith("/dashboard")) {
      const url = request.nextUrl.clone();
      url.pathname = "/login";
      url.search = "?setup=1";
      return NextResponse.redirect(url);
    }
    return response;
  }

  const supabase = createServerClient(config.url, config.anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options)
        );
      },
    },
  });

  // Exchange one-time recovery codes (PKCE). This MUST happen here: cookie
  // writes from page components don't reach the HTTP response, but the proxy
  // attaches them to whatever response it returns.
  if (pathname === "/reset-password") {
    const code = request.nextUrl.searchParams.get("code");
    if (code) {
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (error) {
        const url = request.nextUrl.clone();
        url.pathname = "/reset-password";
        url.search = "?error=invalid";
        return NextResponse.redirect(url);
      }
      // Success → clean URL, carrying the fresh session cookies.
      const clean = NextResponse.redirect(new URL("/reset-password", request.url));
      for (const c of response.cookies.getAll()) clean.cookies.set(c);
      return clean;
    }
  }

  // Validates the JWT with the Auth server and rotates expired sessions.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user && pathname.startsWith("/dashboard")) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    return NextResponse.redirect(url);
  }

  if (user && isPublicAuthPath(pathname)) {
    const url = request.nextUrl.clone();
    url.pathname = "/dashboard";
    url.search = "";
    return NextResponse.redirect(url);
  }

  // Preserve ?next=/... targets for post-login redirects.
  if (!user && pathname === "/login" && !search) {
    /* no-op: plain login visit */
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
