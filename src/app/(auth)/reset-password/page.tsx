import type { Metadata } from "next";
import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { ResetPasswordForm } from "@/components/auth/reset-password-form";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export const metadata: Metadata = {
  title: "Choose a new password",
  description: "Set a new password for your AI YouTube Manager account.",
};

/**
 * Recovery landing page. The one-time PKCE `code` from the email link is
 * exchanged in `src/proxy.ts` (cookie writes must happen there), so by the
 * time this page renders the browser already holds a short-lived session —
 * we only verify it and show the form.
 */
export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ code?: string; error?: string }>;
}) {
  const params = await searchParams;

  if (!isSupabaseConfigured()) {
    return (
      <div className="anim-fade-up">
        <div className="rounded-xl border border-warn-400/30 bg-warn-400/10 px-4 py-4 text-[13.5px] leading-relaxed text-warn-400">
          Supabase isn&apos;t configured yet — set{" "}
          <code className="font-mono text-[12px]">NEXT_PUBLIC_SUPABASE_URL</code> and{" "}
          <code className="font-mono text-[12px]">NEXT_PUBLIC_SUPABASE_ANON_KEY</code> in{" "}
          <code className="font-mono text-[12px]">.env.local</code>.
        </div>
        <p className="mt-5 text-center text-sm text-zinc-500">
          <Link href="/login" className="text-accent-400 hover:underline">
            Back to sign in
          </Link>
        </p>
      </div>
    );
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = supabase
    ? await supabase.auth.getUser()
    : { data: { user: null as null } };

  if (user) return <ResetPasswordForm />;

  // No session: the link was invalid, expired, already used, or opened in a
  // different browser (PKCE verifier missing). All honest failures.
  return (
    <div className="anim-fade-up text-center">
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-accent-500/30 bg-accent-500/10 text-accent-400">
        <AlertTriangle size={22} />
      </div>
      <h2 className="mt-4 text-xl font-semibold tracking-tight text-white">
        This reset link is invalid
      </h2>
      <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-zinc-500">
        {params.error === "invalid"
          ? "The link could not be verified — it may have expired, already been used, or been opened in a different browser."
          : "Recovery links expire after a short time and can only be used once. Request a fresh one and try again."}{" "}
        Password changes always require a valid recovery session.
      </p>
      <div className="mt-6 flex flex-col items-center gap-2.5">
        <Link href="/forgot-password" className="btn btn-primary h-11 px-6 no-underline">
          Request a new link
        </Link>
        <Link href="/login" className="btn btn-ghost h-9 text-sm no-underline">
          Back to sign in
        </Link>
      </div>
    </div>
  );
}
