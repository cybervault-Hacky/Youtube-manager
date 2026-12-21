import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { PricingTiers } from "@/components/marketing/pricing-tiers";

export const metadata: Metadata = {
  title: "Pricing",
  description:
    "Simple pricing for AI YouTube Manager — start free, upgrade for more channels, unlimited AI drafts and advanced automation. Bring your own AI API key.",
};

export default function PricingPage() {
  return (
    <section className="relative overflow-hidden pb-24">
      <div aria-hidden className="bg-grid bg-grid-fade absolute inset-0" />
      <div aria-hidden className="glow glow-red left-1/2 top-[-200px] h-96 w-[680px] -translate-x-1/2 opacity-70" />

      <div className="relative mx-auto max-w-6xl px-5 pt-16 lg:px-8">
        <div className="mx-auto max-w-2xl text-center">
          <p className="overline">Pricing</p>
          <h1 className="mt-4 text-4xl font-semibold tracking-tight text-gradient sm:text-5xl">
            Plans that scale with your comment section
          </h1>
          <p className="mt-5 text-[15.5px] leading-relaxed text-zinc-400">
            Every plan includes the full Comment Manager, AI Personality engine and BYOK
            security. You bring your AI key — we keep the platform price honest.
          </p>
        </div>

        <PricingTiers />

        <div className="mt-20 flex flex-col items-center gap-4 rounded-2xl border border-white/8 bg-ink-850 px-6 py-12 text-center">
          <h2 className="text-2xl font-semibold tracking-tight text-gradient">
            Still deciding?
          </h2>
          <p className="max-w-md text-sm leading-relaxed text-zinc-500">
            Start on the free plan — connect a channel, draft AI replies and upgrade only
            when you need more volume.
          </p>
          <Link href="/register" className="btn btn-primary h-11 px-6">
            Create free account
            <ArrowRight size={15} />
          </Link>
        </div>
      </div>
    </section>
  );
}
