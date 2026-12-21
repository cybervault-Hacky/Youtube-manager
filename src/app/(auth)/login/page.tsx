import type { Metadata } from "next";
import { LoginForm } from "@/components/auth/login-form";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export const metadata: Metadata = {
  title: "Sign in",
  description: "Sign in to your AI YouTube Manager workspace.",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; setup?: string }>;
}) {
  const params = await searchParams;
  const setupNotice = params.setup === "1" || !isSupabaseConfigured();
  return <LoginForm setupNotice={setupNotice} oauthError={params.error} />;
}
