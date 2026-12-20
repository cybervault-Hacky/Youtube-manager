"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowRight, Loader2, PlayCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, FieldError, Input, Label } from "@/components/ui/field";
import { validateLogin, type FieldErrors } from "@/lib/validation";

export function LoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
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
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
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

      {formError && (
        <div
          role="alert"
          className="mt-5 rounded-lg border border-accent-500/30 bg-accent-500/10 px-4 py-3 text-[13px] text-accent-300"
        >
          {formError}
        </div>
      )}

      <form onSubmit={submit} noValidate className="mt-6 space-y-4">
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
            autoComplete="current-password"
            placeholder="••••••••"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={errors.password ? "input-error" : ""}
          />
        </Field>

        <FieldError message={errors.form} />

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

      <Button
        variant="secondary"
        onClick={demo}
        loading={demoLoading}
        className="h-11 w-full"
      >
        {!demoLoading && <PlayCircle size={15} />}
        Explore the demo dashboard
      </Button>
      <p className="mt-2.5 text-center text-[11.5px] text-zinc-600">
        Creates a real local account with clearly-labelled sample data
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
