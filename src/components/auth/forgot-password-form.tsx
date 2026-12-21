"use client";

import { useState } from "react";
import { ArrowLeft, MailCheck, Send } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function ForgotPasswordForm() {
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (!EMAIL_RE.test(email.trim())) {
      setError("Enter a valid email address.");
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFormError(data.error ?? "Could not send the reset link. Try again.");
        return;
      }
      setSent(true);
    } catch {
      setFormError("Network error — check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  if (sent) {
    return (
      <div className="anim-fade-up rounded-xl border border-white/8 bg-white/[0.02] p-6 text-center">
        <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-ok-400/30 bg-ok-400/10 text-ok-400">
          <MailCheck size={20} />
        </div>
        <h3 className="mt-3.5 text-[15px] font-semibold text-zinc-100">Check your inbox</h3>
        <p className="mt-1.5 text-[13.5px] leading-relaxed text-zinc-500">
          If an account exists for{" "}
          <span className="text-zinc-300">{email.trim()}</span>, a recovery link is on its
          way. The link expires shortly for your security.
        </p>
        <div className="mt-5 flex justify-center gap-2.5">
          <Link href="/login" className="btn btn-secondary h-9 px-4 text-sm no-underline">
            <ArrowLeft size={14} />
            Back to sign in
          </Link>
          <Button size="sm" variant="ghost" onClick={() => setSent(false)}>
            Send again
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      {formError && (
        <div
          role="alert"
          className="rounded-lg border border-accent-500/30 bg-accent-500/10 px-4 py-3 text-[13px] text-accent-300"
        >
          {formError}
        </div>
      )}
      <Field label="Email" htmlFor="rp-email" error={error ?? undefined}>
        <Input
          id="rp-email"
          type="email"
          autoComplete="email"
          placeholder="you@studio.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className={error ? "input-error" : ""}
        />
      </Field>
      <Button type="submit" loading={loading} className="h-11 w-full">
        {!loading && <Send size={15} />}
        Send recovery link
      </Button>
    </form>
  );
}
