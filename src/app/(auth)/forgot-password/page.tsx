import type { Metadata } from "next";
import Link from "next/link";
import { ForgotPasswordForm } from "@/components/auth/forgot-password-form";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export const metadata: Metadata = {
  title: "Reset password",
  description: "Request a password reset link for your AI YouTube Manager account.",
};

export default function ForgotPasswordPage() {
  return (
    <div className="anim-fade-up">
      <h2 className="text-2xl font-semibold tracking-tight text-white">Reset your password</h2>
      <p className="mt-1.5 text-sm leading-relaxed text-zinc-500">
        Enter your account email and we&apos;ll send a secure recovery link.
      </p>

      {!isSupabaseConfigured() && (
        <div className="mt-5 rounded-lg border border-warn-400/30 bg-warn-400/10 px-4 py-3 text-[13px] leading-relaxed text-warn-400">
          Supabase isn&apos;t configured yet — set{" "}
          <code className="font-mono text-[12px]">NEXT_PUBLIC_SUPABASE_URL</code> and{" "}
          <code className="font-mono text-[12px]">NEXT_PUBLIC_SUPABASE_ANON_KEY</code> in{" "}
          <code className="font-mono text-[12px]">.env.local</code>.
        </div>
      )}

      <div className="mt-6">
        <ForgotPasswordForm />
      </div>

      <p className="mt-7 text-center text-sm text-zinc-500">
        Remembered it?{" "}
        <Link
          href="/login"
          className="font-medium text-accent-400 transition-colors hover:text-accent-300"
        >
          Back to sign in
        </Link>
      </p>
    </div>
  );
}
