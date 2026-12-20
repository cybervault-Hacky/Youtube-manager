export interface PricingTier {
  id: "free" | "pro" | "studio";
  name: string;
  tagline: string;
  monthly: number;
  yearly: number;
  cta: string;
  href: string;
  featured: boolean;
  features: string[];
  limits: { label: string; value: string }[];
}

export const PRICING_TIERS: PricingTier[] = [
  {
    id: "free",
    name: "Starter",
    tagline: "For creators testing the waters",
    monthly: 0,
    yearly: 0,
    cta: "Start free",
    href: "/register",
    featured: false,
    features: [
      "1 YouTube channel",
      "100 AI-drafted replies / month",
      "1 AI API key (bring your own)",
      "Comment Manager & activity history",
      "Community support",
    ],
    limits: [
      { label: "Channels", value: "1" },
      { label: "AI replies / mo", value: "100" },
      { label: "Automation rules", value: "Basic" },
      { label: "Analytics retention", value: "30 days" },
    ],
  },
  {
    id: "pro",
    name: "Creator Pro",
    tagline: "For serious creators who reply daily",
    monthly: 19,
    yearly: 15,
    cta: "Start 14-day trial",
    href: "/register",
    featured: true,
    features: [
      "5 YouTube channels",
      "Unlimited AI-drafted replies",
      "Full AI Personality engine",
      "Automation rules & quiet hours",
      "Sentiment analytics dashboard",
      "Priority email support",
    ],
    limits: [
      { label: "Channels", value: "5" },
      { label: "AI replies / mo", value: "Unlimited" },
      { label: "Automation rules", value: "Advanced" },
      { label: "Analytics retention", value: "12 months" },
    ],
  },
  {
    id: "studio",
    name: "Studio",
    tagline: "For agencies and multi-channel teams",
    monthly: 49,
    yearly: 39,
    cta: "Start 14-day trial",
    href: "/register",
    featured: false,
    features: [
      "25 YouTube channels",
      "Everything in Creator Pro",
      "Team seats & shared personalities",
      "Bulk moderation workflows",
      "API access & webhooks",
      "Dedicated onboarding",
    ],
    limits: [
      { label: "Channels", value: "25" },
      { label: "AI replies / mo", value: "Unlimited" },
      { label: "Team seats", value: "10" },
      { label: "Analytics retention", value: "Unlimited" },
    ],
  },
];

export const PRICING_FAQ = [
  {
    q: "Do I need my own AI API key?",
    a: "Yes — AI YouTube Manager is BYOK (bring your own key). You connect your OpenAI, Anthropic or Google Gemini key in AI API Settings, keys are encrypted at rest, and your prompts never pass through our servers unencrypted. You keep full control of your provider billing.",
  },
  {
    q: "How does YouTube connection work?",
    a: "We use Google's official OAuth 2.0 flow with YouTube scopes. Google never sees your password, and you can revoke access at any time from your Google account. We only request the scopes needed to read and reply to comments.",
  },
  {
    q: "Does AI reply automatically without my approval?",
    a: "Only if you turn it on. By default Automation runs in review mode: AI drafts replies, you approve them with one click. You can enable full auto-reply per channel and set a daily cap and quiet hours.",
  },
  {
    q: "Can I cancel anytime?",
    a: "Yes. Plans are month-to-month (or yearly with the discount shown). Cancel from Account Settings and you keep access until the end of the billing period. Your data stays exportable.",
  },
  {
    q: "Is my comment data safe?",
    a: "Sessions are signed httpOnly cookies, API keys are encrypted with AES-256-GCM, and passwords are hashed with scrypt. The codebase ships with a documented schema ready for a production Postgres database.",
  },
];
