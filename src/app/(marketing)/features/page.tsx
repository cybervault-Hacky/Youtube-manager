import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  BarChart3,
  Bell,
  Check,
  Clock,
  Frown,
  KeyRound,
  MessageSquareText,
  RefreshCcw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Users,
  Zap,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";

export const metadata: Metadata = {
  title: "Features",
  description:
    "Unified comment inbox, AI reply drafts in your voice, automation rules with quiet hours, sentiment analytics and BYOK security — explore every feature of AI YouTube Manager.",
};

interface Row {
  id: string;
  overline: string;
  title: string;
  body: string;
  points: string[];
  icon: React.ReactNode;
  chips: string[];
}

const ROWS: Row[] = [
  {
    id: "comments",
    overline: "Comment Manager",
    title: "One inbox for every channel you run",
    body: "Comments from every connected channel land in a single triage queue. Search across text, authors and videos; filter by status, channel or sentiment; resolve, reply or escalate without ever opening YouTube Studio.",
    points: [
      "Unified inbox across all connected channels",
      "Full-text search with status & channel filters",
      "Sentiment tags: positive, neutral, negative, question",
      "One-click resolve with a complete audit trail",
      "Clear sample-data mode until your channel is live",
    ],
    icon: <MessageSquareText size={18} />,
    chips: ["Inbox", "Search", "Sentiment"],
  },
  {
    id: "ai",
    overline: "AI Replies",
    title: "Drafts that sound like you, not a bot",
    body: "Hit “Generate draft” and your connected model writes a reply shaped by your personality profile and the context of the video. Edit before sending — or approve with one click when you are happy with it.",
    points: [
      "OpenAI, Anthropic or Google Gemini — your choice",
      "Context-aware: video title + comment text",
      "Edit-in-place composer before anything is sent",
      "Reply history stored on the comment itself",
      "Honest error surfacing when a provider fails",
    ],
    icon: <Sparkles size={18} />,
    chips: ["BYOK", "One-click", "Editable"],
  },
  {
    id: "personality",
    overline: "AI Personality",
    title: "A voice settings panel for your assistant",
    body: "Dial warmth, humor and formality with real sliders. Choose emoji policy, language, a signature sign-off and free-form instructions — every draft across every channel follows the same profile.",
    points: [
      "Warmth / humor / formality sliders (0–100)",
      "Emoji policy: never, occasional, frequent",
      "Custom instructions & signature sign-off",
      "Multi-language reply support",
      "Changes take effect on the very next draft",
    ],
    icon: <SlidersHorizontal size={18} />,
    chips: ["Tone", "Voice", "Rules"],
  },
  {
    id: "automation",
    overline: "Automation Settings",
    title: "Guardrails before autonomy",
    body: "Automation ships in review mode. When you are ready, enable auto-reply with a daily cap, quiet hours, keyword triggers and blocked words — so your assistant knows exactly where the edges are.",
    points: [
      "Review-before-send as the safe default",
      "Daily reply caps and per-channel control",
      "Quiet hours so nothing posts at 3 a.m.",
      "Keyword triggers and blocked-word list",
      "Auto-resolve for low-risk comments",
    ],
    icon: <Zap size={18} />,
    chips: ["Caps", "Quiet hours", "Triggers"],
  },
  {
    id: "analytics",
    overline: "Analytics",
    title: "See what your comment section is telling you",
    body: "Reply volume, sentiment distribution and moderation load over time — plus your own live activity feed, so you always know what the AI did, when, and on your behalf.",
    points: [
      "Comment volume & reply trends over 14 days",
      "Sentiment distribution donut",
      "Live activity timeline of every AI action",
      "Preview analytics clearly labelled until connected",
      "Export-friendly structured data",
    ],
    icon: <BarChart3 size={18} />,
    chips: ["Trends", "Sentiment", "Activity"],
  },
  {
    id: "security",
    overline: "Security & Keys",
    title: "Your credentials stay yours",
    body: "AI keys are encrypted at rest with AES-256-GCM and shown masked forever. Sessions live in signed httpOnly cookies. Google access uses official OAuth scopes you can revoke at any moment.",
    points: [
      "AES-256-GCM encryption for stored API keys",
      "Passwords handled entirely by Supabase Auth — never stored here",
      "Signed, expiring httpOnly session cookies",
      "Official Google OAuth 2.0 — no password sharing",
      "One-click account & data deletion",
    ],
    icon: <ShieldCheck size={18} />,
    chips: ["AES-256", "OAuth", "Supabase Auth"],
  },
];

const MORE = [
  { icon: <Bell size={16} />, title: "Notifications", body: "In-app alerts for welcomes, key events and AI actions." },
  { icon: <Clock size={16} />, title: "Activity History", body: "Every login, reply and settings change, timestamped." },
  { icon: <Users size={16} />, title: "Team-ready", body: "Schema and seats prepared for multi-user studios." },
  { icon: <RefreshCcw size={16} />, title: "Revoke anytime", body: "Disconnect channels or delete your account instantly." },
  { icon: <Frown size={16} />, title: "Spam defense", body: "Blocked words keep toxic or off-brand replies out." },
  { icon: <KeyRound size={16} />, title: "Model choice", body: "Swap providers or models without changing your workflow." },
];

export default function FeaturesPage() {
  return (
    <>
      <section className="relative overflow-hidden">
        <div aria-hidden className="bg-grid bg-grid-fade absolute inset-0" />
        <div aria-hidden className="glow glow-red left-1/2 top-[-180px] h-96 w-[640px] -translate-x-1/2 opacity-70" />
        <div className="relative mx-auto max-w-6xl px-5 pb-16 pt-16 text-center lg:px-8 lg:pt-20">
          <p className="overline">Features</p>
          <h1 className="mx-auto mt-4 max-w-3xl text-4xl font-semibold tracking-tight text-gradient sm:text-5xl">
            A complete comment operations platform
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-[15.5px] leading-relaxed text-zinc-400">
            From first draft to final analytics — every tool you need to run your YouTube
            comment section like a pro, with AI doing the heavy lifting and you holding the
            controls.
          </p>
          <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Link href="/register" className="btn btn-primary h-11 px-6">
              Get Started
              <ArrowRight size={15} />
            </Link>
            <Link href="/pricing" className="btn btn-secondary h-11 px-5">
              See pricing
            </Link>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-5 pb-8 lg:px-8">
        <div className="space-y-6">
          {ROWS.map((row, i) => (
            <article
              key={row.id}
              id={row.id}
              className="card scroll-mt-24 overflow-hidden"
            >
              <div
                className={`grid gap-8 p-6 sm:p-8 lg:grid-cols-2 lg:gap-12 ${
                  i % 2 === 1 ? "lg:[&>div:first-child]:order-2" : ""
                }`}
              >
                <div className="flex flex-col justify-center">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-accent-500/25 bg-accent-500/10 text-accent-400">
                      {row.icon}
                    </span>
                    <p className="overline">{row.overline}</p>
                  </div>
                  <h2 className="mt-4 text-2xl font-semibold tracking-tight text-gradient">
                    {row.title}
                  </h2>
                  <p className="mt-3 text-[14.5px] leading-relaxed text-zinc-500">{row.body}</p>
                  <ul className="mt-5 space-y-2.5">
                    {row.points.map((p) => (
                      <li key={p} className="flex items-start gap-2.5 text-[13.5px] text-zinc-400">
                        <Check size={14} className="mt-0.5 shrink-0 text-accent-400" />
                        {p}
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Decorative panel */}
                <div
                  aria-hidden
                  className="relative flex min-h-[260px] items-center justify-center rounded-xl border border-white/8 bg-black/40 p-5"
                >
                  <div className="glow glow-red inset-x-8 top-8 h-32 opacity-40" />
                  <div className="relative w-full space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex gap-1.5">
                        {row.chips.map((chip, ci) => (
                          <Badge key={chip} tone={ci === 0 ? "red" : "neutral"}>
                            {chip}
                          </Badge>
                        ))}
                      </div>
                      <span className="live-dot h-2 w-2 rounded-full bg-ok-400" />
                    </div>
                    {[0, 1, 2].map((k) => (
                      <div
                        key={k}
                        className="rounded-lg border border-white/8 bg-white/[0.025] p-3.5"
                      >
                        <div className="flex items-center gap-3">
                          <span className="h-7 w-7 rounded-full bg-white/10" />
                          <div className="flex-1 space-y-1.5">
                            <span
                              className="block h-2 rounded-full bg-white/12"
                              style={{ width: `${45 + k * 12}%` }}
                            />
                            <span
                              className="block h-2 rounded-full bg-white/6"
                              style={{ width: `${70 - k * 9}%` }}
                            />
                          </div>
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[9px] font-medium ${
                              k === 0
                                ? "border-accent-500/30 bg-accent-500/10 text-accent-400"
                                : k === 1
                                  ? "border-ok-400/25 bg-ok-400/10 text-ok-400"
                                  : "border-white/10 bg-white/5 text-zinc-500"
                            }`}
                          >
                            {k === 0 ? "AI draft" : k === 1 ? "replied" : "new"}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-5 py-20 lg:px-8">
        <h2 className="text-center text-2xl font-semibold tracking-tight text-gradient sm:text-3xl">
          And the details that make it feel finished
        </h2>
        <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {MORE.map((m) => (
            <div key={m.title} className="card card-hover flex items-start gap-3.5 p-5">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/[0.05] text-accent-400">
                {m.icon}
              </span>
              <div>
                <h3 className="text-sm font-semibold text-zinc-100">{m.title}</h3>
                <p className="mt-1 text-[13px] leading-relaxed text-zinc-500">{m.body}</p>
              </div>
            </div>
          ))}
        </div>

        <div className="mt-14 flex flex-col items-center gap-4 rounded-2xl border border-white/8 bg-ink-850 px-6 py-10 text-center">
          <h3 className="text-xl font-semibold tracking-tight text-white">
            Ready to see it on your own channel?
          </h3>
          <p className="max-w-md text-sm text-zinc-500">
            Create an account, connect a channel and draft your first AI reply in minutes.
          </p>
          <Link href="/register" className="btn btn-primary h-11 px-6">
            Get Started free
            <ArrowRight size={15} />
          </Link>
        </div>
      </section>
    </>
  );
}
