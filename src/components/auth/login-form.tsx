"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowRight, AlertTriangle, PlayCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, FieldError, Input } from "@/components/ui/field";
import { validateLogin, type FieldErrors } from "@/lib/validation";

const ERROR_MESSAGES: Record<string, string> = {
  oauth: "Google sign-in failed or was cancelled. Please try again.",
  access_denied: "You declined the Google authorization.",
  setup: "",
};

export function LoginForm({
  setupNotice,
  oauthError,
}: {
  setupNotice: boolean;
  oauthError?: string;
}) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(
    oauthError && ERROR_MESSAGES[oauthError] ? ERROR_MESSAGES[oauthError] : null
  );
  const [loading, setLoading] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    const { ok, errors: clientErrors } = validateLogin({ email, password });
    if (!ok) {
      setErrors(clientErrors);
      return;
    }
    setErrors({});
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFormError(data.error ?? "Sign in failed. Please try again.");
        setErrors(data.fields ?? {});
        return;
      }
      router.push("/dashboard");
      router.refresh();
    } catch {
      setFormError("Network error — check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  async function demo() {
    setDemoLoading(true);
    setFormError(null);
    try {
      const res = await fetch("/api/auth/demo", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFormError(data.error ?? "Could not start the demo.");
        return;
      }
      router.push("/dashboard");
      router.refresh();
    } catch {
      setFormError("Network error — check your connection and try again.");
    } finally {
      setDemoLoading(false);
    }
  }

  return (
    <div className="anim-fade-up">
      <h2 className="text-2xl font-semibold tracking-tight text-white">Welcome back</h2>
      <p className="mt-1.5 text-sm text-zinc-500">
        Sign in to your workspace to manage comments.
      </p>

      {setupNotice && (
        <div className="mt-5 flex items-start gap-3 rounded-lg border border-warn-400/30 bg-warn-400/10 px-4 py-3 text-[13px] leading-relaxed text-warn-400">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" />
          <span>
            Supabase isn&apos;t configured yet. Set{" "}
            <code className="font-mono text-[12px]">NEXT_PUBLIC_SUPABASE_URL</code> and{" "}
            <code className="font-mono text-[12px]">NEXT_PUBLIC_SUPABASE_ANON_KEY</code>{" "}
            in <code className="font-mono text-[12px]">.env.local</code> — see README.
          </span>
        </div>
      )}

      {formError && (
        <div
          role="alert"
          className="mt-5 rounded-lg border border-accent-500/30 bg-accent-500/10 px-4 py-3 text-[13px] text-accent-300"
        >
          {formError}
        </div>
      )}

      <a
        href="/api/auth/google"
        className="btn btn-secondary mt-6 h-11 w-full text-[15px] no-underline"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden>
          <path
            fill="currentColor"
            d="M21.35 11.1h-9.18v2.92h5.27c-.23 1.4-1.66 4.1-5.27 4.1-3.17 0-5.76-2.62-5.76-5.86s2.59-5.86 5.76-5.86c1.8 0 3.01.77 3.7 1.43l2.52-2.43C16.79 3.9 14.68 3 12.17 3 7.03 3 2.86 7.17 2.86 12.3s4.17 9.3 9.31 9.3c5.37 0 8.94-3.77 8.94-9.08 0-.61-.07-1.07-.16-1.42Z"
          />
        </svg>
        Continue with Google
      </a>

      <div className="my-5 flex items-center gap-3">
        <span className="h-px flex-1 bg-white/8" />
        <span className="text-[11px] uppercase tracking-wider text-zinc-600">or</span>
        <span className="h-px flex-1 bg-white/8" />
      </div>

      <form onSubmit={submit} noValidate className="space-y-4">
        <Field label="Email" htmlFor="email" error={errors.email}>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            placeholder="you@studio.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={errors.email ? "input-error" : ""}
          />
        </Field>

        <div className="flex items-center justify-between">
          <label className="field-label mb-0" htmlFor="password">
            Password
          </label>
          <Link
            href="/forgot-password"
            className="text-[12.5px] text-zinc-500 transition-colors hover:text-accent-400"
          >
            Forgot password?
          </Link>
        </div>
        <Input
          id="password"
          type="password"
          autoComplete="current-password"
          placeholder="••••••••"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className={errors.password ? "input-error" : ""}
        />
        <FieldError message={errors.password} />

        <Button type="submit" loading={loading} className="h-11 w-full">
          Sign in
          {!loading && <ArrowRight size={15} />}
        </Button>
      </form>

      <div className="my-5 flex items-center gap-3">
        <span className="h-px flex-1 bg-white/8" />
        <span className="text-[11px] uppercase tracking-wider text-zinc-600">or</span>
        <span className="h-px flex-1 bg-white/8" />
      </div>

      <Button variant="secondary" onClick={demo} loading={demoLoading} className="h-11 w-full">
        {!demoLoading && <PlayCircle size={15} />}
        Explore the demo dashboard
      </Button>
      <p className="mt-2.5 text-center text-[11.5px] text-zinc-600">
        Creates a real Supabase account with clearly-labelled sample data
      </p>

      <p className="mt-7 text-center text-sm text-zinc-500">
        New here?{" "}
        <Link
          href="/register"
          className="font-medium text-accent-400 transition-colors hover:text-accent-300"
        >
          Create an account
        </Link>
      </p>
    </div>
  );
}
