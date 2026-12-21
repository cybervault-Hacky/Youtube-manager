import Link from "next/link";
import {
  ArrowRight,
  BarChart3,
  Bot,
  KeyRound,
  MessageSquareText,
  MousePointerClick,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Zap,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import MarketingCTA from "@/components/effects/MarketingCTA";

const FEATURES = [
  {
    icon: MessageSquareText,
    title: "Unified Comment Manager",
    body: "Every comment from every connected channel in one triage inbox — filter by sentiment, status, video or keyword.",
    tag: "Inbox",
  },
  {
    icon: Sparkles,
    title: "AI drafts in your voice",
    body: "One click produces a reply tuned to your personality profile. Edit it, approve it, or let automation send it.",
    tag: "AI",
  },
  {
    icon: SlidersHorizontal,
    title: "Personality engine",
    body: "Warmth, humor, formality, emoji policy and custom instructions — every draft is shaped by your settings.",
    tag: "Tone",
  },
  {
    icon: Zap,
    title: "Automation you control",
    body: "Daily reply caps, quiet hours, keyword triggers and blocked words. Review-before-send is the default.",
    tag: "Rules",
  },
  {
    icon: BarChart3,
    title: "Sentiment analytics",
    body: "Track reply volume, sentiment shifts and moderation load over time with charts built for creators.",
    tag: "Insights",
  },
  {
    icon: KeyRound,
    title: "Bring your own AI key",
    body: "Connect OpenAI, Anthropic or Gemini. Keys are AES-256-GCM encrypted at rest and never logged.",
    tag: "BYOK",
  },
];

const STEPS = [
  {
    n: "01",
    title: "Connect your channel",
    body: "Sign in with Google's official OAuth flow — we only request the YouTube scopes needed for comments.",
  },
  {
    n: "02",
    title: "Tune your AI",
    body: "Add your AI API key, shape the personality, and set the automation rules that feel right.",
  },
  {
    n: "03",
    title: "Review or automate",
    body: "Approve AI drafts with one click, or flip on auto-reply with caps and quiet hours per channel.",
  },
  {
    n: "04",
    title: "Measure & improve",
    body: "Watch sentiment, reply volume and response time — then adjust personality and rules from the data.",
  },
];

const CAPABILITIES = [
  {
    icon: ShieldCheck,
    title: "Encrypted at rest",
    body: "API keys sealed with AES-256-GCM. Passwords are managed by Supabase Auth and never touch our code. Sessions in signed httpOnly cookies.",
  },
  {
    icon: MousePointerClick,
    title: "Approval first",
    body: "Nothing posts without your say-so until you explicitly enable auto-reply for a channel.",
  },
  {
    icon: Bot,
    title: "Your key, your model",
    body: "Pick OpenAI, Anthropic or Gemini — and the exact model — so replies match your budget and taste.",
  },
];


export default function LandingPage() {
  return (
    <>
      {/* ── Hero ─────────────────────────────────────────────────────────── */}
      <section className="relative overflow-hidden noise">
        <div aria-hidden className="bg-grid bg-grid-fade absolute inset-0" />
        <div aria-hidden className="glow glow-red -top-40 left-1/2 h-[480px] w-[720px] -translate-x-1/2 opacity-80" />
        <div
          aria-hidden
          className="glow left-[-160px] top-64 h-72 w-72 opacity-40"
          style={{ background: "radial-gradient(circle, rgba(96,165,250,0.25), transparent 65%)" }}
        />

        <div className="relative mx-auto max-w-6xl px-5 pb-24 pt-20 text-center lg:px-8 lg:pt-28">
          <div className="anim-fade-up mx-auto flex w-fit items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] py-1.5 pl-2 pr-3.5 text-[12.5px] text-zinc-400 backdrop-blur">
            <span className="rounded-full bg-accent-500/15 px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-wider text-accent-400">
              New
            </span>
            Bring-your-own-key AI replies for YouTube
          </div>

          <h1 className="anim-fade-up mt-7 text-4xl font-semibold leading-[1.05] tracking-tight text-gradient sm:text-6xl lg:text-7xl [animation-delay:80ms]">
            Your YouTube Channel.
            <br />
            <span className="text-gradient-red">Your AI.</span> Your Rules.
          </h1>

          <p className="anim-fade-up mx-auto mt-6 max-w-2xl text-balance text-[15.5px] leading-relaxed text-zinc-400 sm:text-lg [animation-delay:160ms]">
            Automatic comment management with AI-powered replies. Connect your channels,
            bring your own AI API key, and let AI draft, moderate and send
            replies in your voice — with full approval control.
          </p>

          <div className="anim-fade-up mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row [animation-delay:240ms]">
            <MarketingCTA>
              <Link href="/register" className="btn creative-button btn-primary h-12 px-7 text-[15px]">
                Get Started
                <ArrowRight size={16} />
              </Link>
            </MarketingCTA>
            <Link href="/features" className="btn btn-secondary h-12 px-6 text-[15px]">
              See how it works
            </Link>
          </div>

          <p className="anim-fade-up mt-5 text-[12.5px] text-zinc-600 [animation-delay:300ms]">
            Revoke Google access anytime
          </p>

        </div>
      </section>

      {/* ── Integrations strip ───────────────────────────────────────────── */}
      <section className="border-y border-white/8 bg-ink-900/60">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-center gap-x-8 gap-y-3 px-5 py-6 lg:px-8">
          <span className="font-mono text-[10.5px] uppercase tracking-[0.2em] text-zinc-600">
            Built on
          </span>
          {[
            "YouTube Data API",
            "Google OAuth 2.0",
            "OpenAI",
            "Anthropic",
            "Google Gemini",
          ].map((name) => (
            <span
              key={name}
              className="text-[13px] font-medium tracking-tight text-zinc-500 transition-colors hover:text-zinc-300"
            >
              {name}
            </span>
          ))}
        </div>
      </section>

      {/* ── Features ─────────────────────────────────────────────────────── */}
      <section id="features" className="relative py-24 lg:py-28">
        <div className="mx-auto max-w-6xl px-5 lg:px-8">
          <div className="max-w-2xl">
            <p className="overline">Features</p>
            <h2 className="mt-3 text-3xl font-semibold tracking-tight text-gradient sm:text-4xl">
              Everything between you and your comment section
            </h2>
            <p className="mt-4 text-[15px] leading-relaxed text-zinc-500">
              Stop drowning in replies. This turns your comment section into a
              focused workflow — triage, draft, approve, analyze.
            </p>
          </div>

          <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((f, i) => (
              <div
                key={f.title}
                className="anim-fade-up card card-hover group relative overflow-hidden p-6"
                style={{ animationDelay: `${i * 70}ms` }}
              >
                <div className="absolute -right-8 -top-8 h-24 w-24 rounded-full bg-accent-500/8 blur-2xl transition-all duration-500 group-hover:bg-accent-500/20" />
                <div className="relative flex h-10 w-10 items-center justify-center rounded-xl border border-accent-500/25 bg-accent-500/10 text-accent-400">
                  <f.icon size={18} />
                </div>
                <div className="relative mt-4 flex items-center gap-2">
                  <h3 className="text-[15px] font-semibold tracking-tight text-zinc-100">
                    {f.title}
                  </h3>
                  <Badge tone="neutral" className="hidden sm:inline-flex">
                    {f.tag}
                  </Badge>
                </div>
                <p className="relative mt-2 text-[13.5px] leading-relaxed text-zinc-500">
                  {f.body}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── Workflow ─────────────────────────────────────────────────────── */}
      <section className="relative overflow-hidden border-y border-white/8 bg-ink-900/40 py-24 lg:py-28">
        <div aria-hidden className="glow glow-red right-[-200px] top-1/3 h-80 w-80 opacity-40" />
        <div className="relative mx-auto max-w-6xl px-5 lg:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <p className="overline">How it works</p>
            <h2 className="mt-3 text-3xl font-semibold tracking-tight text-gradient sm:text-4xl">
              From setup to sent in four steps
            </h2>
          </div>

          <div className="mt-14 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((step, i) => (
              <div key={step.n} className="anim-fade-up relative" style={{ animationDelay: `${i * 90}ms` }}>
                <div className="flex items-center gap-3">
                  <span className="font-mono text-sm font-semibold text-accent-400">{step.n}</span>
                  <span className="h-px flex-1 bg-gradient-to-r from-accent-500/40 to-transparent" />
                </div>
                <h3 className="mt-4 text-[15px] font-semibold tracking-tight text-zinc-100">
                  {step.title}
                </h3>
                <p className="mt-2 text-[13.5px] leading-relaxed text-zinc-500">{step.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── Capabilities ─────────────────────────────────────────────────── */}
      <section className="py-20">
        <div className="mx-auto grid max-w-6xl gap-4 px-5 sm:grid-cols-3 lg:px-8">
          {CAPABILITIES.map((c) => (
            <div key={c.title} className="card flex items-start gap-4 p-5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/[0.05] text-zinc-300">
                <c.icon size={17} />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-zinc-100">{c.title}</h3>
                <p className="mt-1 text-[13px] leading-relaxed text-zinc-500">{c.body}</p>
              </div>
            </div>
          ))}
        </div>
      </section>


      {/* ── CTA ──────────────────────────────────────────────────────────── */}
      <section className="pb-24">
        <div className="mx-auto max-w-6xl px-5 lg:px-8">
          <div className="relative overflow-hidden rounded-3xl border border-white/10 bg-ink-850 px-6 py-14 text-center noise sm:px-12">
            <div aria-hidden className="glow glow-red left-1/2 top-[-140px] h-72 w-[560px] -translate-x-1/2" />
            <div aria-hidden className="bg-grid bg-grid-fade absolute inset-0 opacity-60" />
            <div className="relative">
              <h2 className="mx-auto max-w-2xl text-3xl font-semibold tracking-tight text-gradient sm:text-4xl">
                Take back your comment section
              </h2>
              <p className="mx-auto mt-4 max-w-xl text-[15px] leading-relaxed text-zinc-400">
                Set up in minutes. Draft your first AI reply today with your own key
                and your own rules.
              </p>
              <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
                <Link href="/register" className="btn creative-button btn-primary h-12 px-7 text-[15px]">
                  Get Started
                  <ArrowRight size={16} />
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
