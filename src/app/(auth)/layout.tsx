import Link from "next/link";
import { Check } from "lucide-react";
import { Logo } from "@/components/brand/logo";

const BULLETS = [
  "Unified inbox for every connected channel",
  "AI drafts shaped by your personality profile",
  "Review-before-send automation with quiet hours",
  "Bring your own OpenAI, Anthropic or Gemini key",
];

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.05fr_1fr]">
      {/* Branding panel */}
      <aside className="relative hidden overflow-hidden border-r border-white/8 bg-ink-900 lg:flex lg:flex-col lg:justify-between">
        <div aria-hidden className="bg-grid bg-grid-fade absolute inset-0" />
        <div aria-hidden className="glow glow-red -left-24 -top-24 h-96 w-96 opacity-70" />
        <div
          aria-hidden
          className="glow bottom-16 right-[-120px] h-72 w-72 opacity-40"
          style={{
            background: "radial-gradient(circle, rgba(96,165,250,0.22), transparent 65%)",
          }}
        />

        <div className="relative px-10 pt-9">
          <Link href="/" aria-label="AI YouTube Manager home">
            <Logo />
          </Link>
        </div>

        <div className="relative px-10 pb-4">
          <p className="overline">Creator workspace</p>
          <h1 className="mt-4 max-w-md text-3xl font-semibold leading-tight tracking-tight text-gradient xl:text-4xl">
            Your YouTube Channel.
            <br />
            <span className="text-gradient-red">Your AI.</span> Your Rules.
          </h1>
          <p className="mt-4 max-w-md text-sm leading-relaxed text-zinc-500">
            Automatic comment management and AI-powered replies — with your key, your
            personality and your approval.
          </p>
          <ul className="mt-8 space-y-3">
            {BULLETS.map((b) => (
              <li key={b} className="flex items-center gap-3 text-[13.5px] text-zinc-400">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent-500/15 text-accent-400">
                  <Check size={12} />
                </span>
                {b}
              </li>
            ))}
          </ul>
        </div>

        <div className="relative border-t border-white/8 px-10 py-6">
          <p className="text-xs leading-relaxed text-zinc-600">
            Sessions are signed httpOnly cookies · API keys encrypted with AES-256-GCM ·
            Google OAuth for channel access
          </p>
        </div>
      </aside>

      {/* Form side */}
      <div className="relative flex items-center justify-center px-5 py-12 sm:px-10">
        <div aria-hidden className="glow glow-red left-1/2 top-[-140px] h-64 w-96 -translate-x-1/2 opacity-40 lg:hidden" />
        <div className="relative w-full max-w-[420px]">
          <div className="mb-8 lg:hidden">
            <Link href="/" aria-label="AI YouTube Manager home">
              <Logo />
            </Link>
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}
