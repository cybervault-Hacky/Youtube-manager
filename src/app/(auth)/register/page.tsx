import type { Metadata } from "next";
import { RegisterForm } from "@/components/auth/register-form";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export const metadata: Metadata = {
  title: "Create account",
  description: "Create an account and start managing comments with AI.",
};

export default function RegisterPage() {
  return <RegisterForm setupNotice={!isSupabaseConfigured()} />;
}
