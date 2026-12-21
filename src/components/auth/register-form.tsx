"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowRight, Check, MailCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { validateRegister, type FieldErrors } from "@/lib/validation";
import { cn } from "@/lib/utils";

function passwordStrength(pw: string): { score: number; label: string } {
  let score = 0;
  if (pw.length >= 8) score++;
  if (pw.length >= 12) score++;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score++;
  if (/[0-9]/.test(pw)) score++;
  if (/[^a-zA-Z0-9]/.test(pw)) score++;
  const labels = ["Too weak", "Weak", "Fair", "Good", "Strong", "Excellent"];
  return { score, label: labels[Math.min(score, 5)] };
}

export function RegisterForm({ setupNotice }: { setupNotice: boolean }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [awaitingConfirm, setAwaitingConfirm] = useState(false);

  const strength = passwordStrength(password);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    const { ok, errors: clientErrors } = validateRegister({
      name,
      email,
      password,
      confirm,
      acceptTerms: accepted,
    });
    if (!ok) {
      setErrors(clientErrors);
      return;
    }
    setErrors({});
    setLoading(true);
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, email, password, confirm, acceptTerms: accepted }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFormError(data.error ?? "Registration failed. Please try again.");
        setErrors(data.fields ?? {});
        return;
      }
      if (data.needsEmailConfirmation) {
        setAwaitingConfirm(true);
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

  if (awaitingConfirm) {
    return (
      <div className="anim-fade-up text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-ok-400/30 bg-ok-400/10 text-ok-400">
          <MailCheck size={22} />
        </div>
        <h2 className="mt-4 text-xl font-semibold tracking-tight text-white">
          Confirm your email
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-zinc-500">
          We sent a confirmation link to <span className="text-zinc-300">{email}</span>.
          Open it to activate your account, then sign in.
        </p>
        <div className="mt-6 flex flex-col gap-2.5">
          <Link href="/login" className="btn btn-primary h-11 no-underline">
            Go to sign in
          </Link>
          <button
            type="button"
            className="btn btn-ghost h-9 text-sm"
            onClick={() => setAwaitingConfirm(false)}
          >
            Use a different email
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="anim-fade-up">
      <h2 className="text-2xl font-semibold tracking-tight text-white">
        Create your workspace
      </h2>
      <p className="mt-1.5 text-sm text-zinc-500">
        Bring your own AI API key to start managing comments.
      </p>

      {setupNotice && (
        <div className="mt-5 rounded-lg border border-warn-400/30 bg-warn-400/10 px-4 py-3 text-[13px] leading-relaxed text-warn-400">
          Supabase isn&apos;t configured yet — set{" "}
          <code className="font-mono text-[12px]">NEXT_PUBLIC_SUPABASE_URL</code> and{" "}
          <code className="font-mono text-[12px]">NEXT_PUBLIC_SUPABASE_ANON_KEY</code> in{" "}
          <code className="font-mono text-[12px]">.env.local</code>.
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
        <Field label="Full name" htmlFor="name" error={errors.name}>
          <Input
            id="name"
            autoComplete="name"
            placeholder="Alex Creator"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={errors.name ? "input-error" : ""}
          />
        </Field>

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

        <Field label="Password" htmlFor="password" error={errors.password}>
          <Input
            id="password"
            type="password"
            autoComplete="new-password"
            placeholder="At least 8 characters"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={errors.password ? "input-error" : ""}
          />
        </Field>

        {password.length > 0 && (
          <div className="flex items-center gap-3">
            <div className="flex flex-1 gap-1">
              {[0, 1, 2, 3, 4].map((i) => (
                <span
                  key={i}
                  className={cn(
                    "h-1 flex-1 rounded-full transition-colors duration-300",
                    i < strength.score
                      ? strength.score <= 2
                        ? "bg-accent-500"
                        : strength.score <= 3
                          ? "bg-warn-400"
                          : "bg-ok-400"
                      : "bg-white/10"
                  )}
                />
              ))}
            </div>
            <span className="w-16 text-right font-mono text-[10.5px] uppercase tracking-wider text-zinc-600">
              {strength.label}
            </span>
          </div>
        )}

        <Field label="Confirm password" htmlFor="confirm" error={errors.confirm}>
          <Input
            id="confirm"
            type="password"
            autoComplete="new-password"
            placeholder="Repeat your password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            className={errors.confirm ? "input-error" : ""}
          />
        </Field>

        <div>
          <label className="flex cursor-pointer items-start gap-3 text-[13px] leading-snug text-zinc-500">
            <input
              type="checkbox"
              checked={accepted}
              onChange={(e) => setAccepted(e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded border-white/20 bg-black/40 accent-accent-500"
            />
            <span>
              I agree to the{" "}
              <Link
                href="/terms"
                target="_blank"
                className="text-zinc-300 underline-offset-2 hover:text-white hover:underline"
              >
                Terms of Service
              </Link>{" "}
              and{" "}
              <Link
                href="/privacy"
                target="_blank"
                className="text-zinc-300 underline-offset-2 hover:text-white hover:underline"
              >
                Privacy Policy
              </Link>
              .
            </span>
          </label>
          {errors.terms && <p className="field-error">{errors.terms}</p>}
        </div>

        <Button type="submit" loading={loading} className="h-11 w-full">
          {!loading && <Check size={15} />}
          Create account
        </Button>
      </form>

      <p className="mt-7 text-center text-sm text-zinc-500">
        Already have an account?{" "}
        <Link
          href="/login"
          className="font-medium text-accent-400 transition-colors hover:text-accent-300"
        >
          Sign in
        </Link>
      </p>
    </div>
  );
}
