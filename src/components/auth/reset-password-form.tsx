"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Check, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";

export function ResetPasswordForm() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    const nextErrors: Record<string, string> = {};
    if (password.length < 8) nextErrors.password = "Use at least 8 characters.";
    else if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password))
      nextErrors.password = "Include at least one letter and one number.";
    if (password !== confirm) nextErrors.confirm = "Passwords do not match.";
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setLoading(true);
    try {
      const res = await fetch("/api/auth/update-password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFormError(data.error ?? "Could not update your password.");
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

  return (
    <div className="anim-fade-up">
      <div className="mb-5 flex items-center gap-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-accent-500/25 bg-accent-500/10 text-accent-400">
          <ShieldCheck size={19} />
        </span>
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-white">
            Choose a new password
          </h2>
          <p className="text-[13px] text-zinc-500">Your identity has been verified.</p>
        </div>
      </div>

      {formError && (
        <div
          role="alert"
          className="mb-5 rounded-lg border border-accent-500/30 bg-accent-500/10 px-4 py-3 text-[13px] text-accent-300"
        >
          {formError}
        </div>
      )}

      <form onSubmit={submit} noValidate className="space-y-4">
        <Field label="New password" htmlFor="np" error={errors.password}>
          <Input
            id="np"
            type="password"
            autoComplete="new-password"
            placeholder="At least 8 characters"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={errors.password ? "input-error" : ""}
          />
        </Field>
        <Field label="Confirm new password" htmlFor="npc" error={errors.confirm}>
          <Input
            id="npc"
            type="password"
            autoComplete="new-password"
            placeholder="Repeat the password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            className={errors.confirm ? "input-error" : ""}
          />
        </Field>
        <Button type="submit" loading={loading} className="h-11 w-full">
          {!loading && <Check size={15} />}
          Update password
        </Button>
      </form>
    </div>
  );
}
