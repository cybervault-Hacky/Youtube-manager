"use client";

import Link from "next/link";
import { Check, Minus } from "lucide-react";
import { Faq } from "@/components/marketing/faq";
import { PRICING_FAQ, PRICING_TIERS, type PricingTier } from "@/lib/pricing";
import { cn } from "@/lib/utils";
import { useState } from "react";

const COMPARE_ROWS: Array<{ label: string; values: Array<string | boolean> }> = [
  { label: "Connected channels", values: ["1", "5", "25"] },
  { label: "AI-drafted replies", values: ["100 / month", "Unlimited", "Unlimited"] },
  { label: "AI providers", values: ["OpenAI, Anthropic, Gemini", "All + model picker", "All + model picker"] },
  { label: "AI Personality engine", values: [true, true, true] },
  { label: "Comment Manager inbox", values: [true, true, true] },
  { label: "Automation & quiet hours", values: ["Basic", "Advanced", "Advanced"] },
  { label: "Sentiment analytics", values: ["30-day retention", "12-month retention", "Unlimited retention"] },
  { label: "Activity history", values: ["30 days", "Unlimited", "Unlimited"] },
  { label: "Team seats", values: ["1", "3", "10"] },
  { label: "API access & webhooks", values: [false, false, true] },
  { label: "Support", values: ["Community", "Priority email", "Dedicated onboarding"] },
];

function Cell({ value }: { value: string | boolean }) {
  if (value === true) return <Check size={16} className="mx-auto text-ok-400" />;
  if (value === false) return <Minus size={16} className="mx-auto text-zinc-700" />;
  return <span className="text-[13px] text-zinc-400">{value}</span>;
}

export function PricingTiers() {
  const [yearly, setYearly] = useState(true);

  const price = (tier: PricingTier) => (yearly ? tier.yearly : tier.monthly);

  return (
    <>
      {/* toggle */}
      <div className="mt-10 flex flex-col items-center gap-3">
        <div className="flex items-center gap-1 rounded-lg border border-white/8 bg-black/40 p-1">
          <button
            type="button"
            onClick={() => setYearly(false)}
            className={cn(
              "rounded-md px-4 py-1.5 text-[13px] font-medium transition-all",
              !yearly ? "bg-white/10 text-white" : "text-zinc-500 hover:text-zinc-300"
            )}
          >
            Monthly
          </button>
          <button
            type="button"
            onClick={() => setYearly(true)}
            className={cn(
              "rounded-md px-4 py-1.5 text-[13px] font-medium transition-all",
              yearly ? "bg-white/10 text-white" : "text-zinc-500 hover:text-zinc-300"
            )}
          >
            Yearly
          </button>
        </div>
        <p className="text-[12.5px] text-zinc-500">
          {yearly ? (
            <>
              Planned yearly pricing saves <span className="text-ok-400">20%</span> — two
              months free
            </>
          ) : (
            "Planned: switch to yearly and get two months free"
          )}
        </p>
      </div>

      {/* Honest status: no payment processing is wired up yet. */}
      <div className="mx-auto mt-8 flex max-w-3xl items-start gap-3 rounded-xl border border-amber-500/25 bg-amber-500/[0.06] px-4 py-3.5">
        <span aria-hidden className="mt-0.5 h-2 w-2 shrink-0 rounded-full bg-amber-400" />
        <p className="text-[13px] leading-relaxed text-amber-200/90">
          <strong className="font-semibold text-amber-100">Billing is not live yet.</strong>{" "}
          Sign-up is free, no payment details are collected, and every account currently has
          full access. The prices and limits below describe the plans we intend to offer
          once payments are connected.
        </p>
      </div>

      {/* tiers */}
      <div className="mt-10 grid gap-5 lg:grid-cols-3">
        {PRICING_TIERS.map((tier) => (
          <div
            key={tier.id}
            className={cn(
              "card relative flex flex-col p-7",
              tier.featured &&
                "border-accent-500/45 shadow-[0_0_70px_-24px_rgba(255,59,78,0.4)] lg:-translate-y-2"
            )}
          >
            {tier.featured && (
              <span className="absolute -top-3.5 left-7 rounded-full bg-accent-500 px-3.5 py-1 text-[10.5px] font-semibold uppercase tracking-wider text-white shadow-lg shadow-accent-500/30">
                Most popular
              </span>
            )}
            <h3 className="text-sm font-semibold uppercase tracking-[0.14em] text-zinc-400">
              {tier.name}
            </h3>
            <p className="mt-1.5 text-[13px] text-zinc-500">{tier.tagline}</p>

            <div className="mt-5 flex items-baseline gap-2">
              <span className="text-5xl font-semibold tracking-tight text-white">
                ${price(tier)}
              </span>
              <span className="text-sm text-zinc-500">/ month</span>
            </div>
            <p className="mt-1 h-4 text-[12px] text-zinc-600">
              {tier.monthly === 0
                ? "Free forever"
                : "Planned price — not billed yet"}
            </p>

            <ul className="mt-6 flex-1 space-y-3">
              {tier.features.map((f) => (
                <li key={f} className="flex items-start gap-2.5 text-[13.5px] leading-snug text-zinc-300">
                  <Check size={15} className="mt-0.5 shrink-0 text-accent-400" />
                  {f}
                </li>
              ))}
            </ul>

            <Link
              href={tier.href}
              className={cn(
                "btn mt-7 h-11 w-full",
                tier.featured ? "btn-primary" : "btn-secondary"
              )}
            >
              {tier.cta}
            </Link>
          </div>
        ))}
      </div>

      {/* comparison */}
      <div className="mt-20">
        <h2 className="text-center text-2xl font-semibold tracking-tight text-gradient">
          Compare plans in detail
        </h2>
        <div className="card mt-8 overflow-x-auto">
          <table className="w-full min-w-[640px] border-collapse text-left">
            <thead>
              <tr className="border-b border-white/8">
                <th className="px-5 py-4 text-[11px] font-medium uppercase tracking-wider text-zinc-600">
                  Feature
                </th>
                {PRICING_TIERS.map((t) => (
                  <th
                    key={t.id}
                    className={cn(
                      "px-5 py-4 text-center text-[11px] font-medium uppercase tracking-wider",
                      t.featured ? "text-accent-400" : "text-zinc-600"
                    )}
                  >
                    {t.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {COMPARE_ROWS.map((row) => (
                <tr key={row.label} className="border-b border-white/[0.05] last:border-0">
                  <td className="px-5 py-3.5 text-[13.5px] text-zinc-300">{row.label}</td>
                  {row.values.map((v, i) => (
                    <td key={i} className="px-5 py-3.5 text-center">
                      <Cell value={v} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* faq */}
      <div className="mt-20">
        <h2 className="text-center text-2xl font-semibold tracking-tight text-gradient">
          Frequently asked questions
        </h2>
        <div className="mx-auto mt-8 max-w-3xl">
          <Faq items={PRICING_FAQ} />
        </div>
      </div>
    </>
  );
}
