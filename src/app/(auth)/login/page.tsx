import type { Metadata } from "next";
import { LoginForm } from "@/components/auth/login-form";

export const metadata: Metadata = {
  title: "Sign in",
  description: "Sign in to your AI YouTube Manager workspace.",
};

export default function LoginPage() {
  return <LoginForm />;
}
