import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Terms of Service",
  description:
    "The terms that govern your use of AI YouTube Manager — accounts, acceptable use, AI output responsibilities, YouTube compliance and more.",
};

const SECTIONS: Array<{ id: string; title: string; paragraphs: string[]; bullets?: string[] }> = [
  {
    id: "acceptance",
    title: "1. Acceptance of terms",
    paragraphs: [
      "By creating an account or using AI YouTube Manager (the “Service”), you agree to be bound by these Terms of Service. If you do not agree, do not use the Service.",
    ],
  },
  {
    id: "account",
    title: "2. Your account",
    paragraphs: [
      "You are responsible for maintaining the confidentiality of your password and for all activity under your account. You must provide accurate information and promptly update it if it changes.",
      "You must be at least 13 years old to use the Service. If you are under the age of majority in your jurisdiction, you may only use the Service with the consent of a parent or guardian.",
    ],
  },
  {
    id: "your-data",
    title: "3. Your content and keys",
    paragraphs: [
      "You retain all rights to the content you submit — comments, replies, instructions and channel data. You grant us only the limited licence needed to operate the Service on your behalf.",
      "API keys you provide belong to you. They are encrypted at rest and used solely to call the AI provider you selected in order to fulfil your requests. You are responsible for your own usage and billing with that provider.",
    ],
  },
  {
    id: "acceptable-use",
    title: "4. Acceptable use",
    paragraphs: [
      "You agree not to misuse the Service. In particular, you will not:",
    ],
    bullets: [
      "Post spam, harassment, hate speech, deceptive or infringing content through the Service.",
      "Use automation to manipulate engagement, impersonate others or evade YouTube's policies.",
      "Attempt to gain unauthorised access to other accounts, systems or data.",
      "Reverse engineer, resell or abuse the Service or its API beyond documented personal/team use.",
      "Use the Service in violation of YouTube's Terms of Service or Google API policies.",
    ],
  },
  {
    id: "ai-output",
    title: "5. AI output and moderation responsibility",
    paragraphs: [
      "AI-generated replies are probabilistic outputs. You are solely responsible for reviewing, approving and standing behind anything sent from your channel. We provide review-before-send defaults and automation guardrails, but the choice to enable auto-reply and the content of replies are yours.",
      "You must comply with all applicable laws and platform policies for the comments you manage and the replies you send.",
    ],
  },
  {
    id: "youtube",
    title: "6. YouTube compliance",
    paragraphs: [
      "Channel connection is performed via Google's official OAuth 2.0 flow and the YouTube Data API. Your use of the Service must comply with YouTube's Terms of Service, the Google API Services User Data Policy and the YouTube API Services Quota requirements.",
      "We are not affiliated with or endorsed by Google or YouTube.",
    ],
  },
  {
    id: "plans",
    title: "7. Plans, trials and billing",
    paragraphs: [
      "The Starter plan is free. Paid plans may be trialled for 14 days and are billed in advance, monthly or yearly. You may cancel at any time; access continues until the end of the paid period. Fees are non-refundable except where required by law.",
    ],
  },
  {
    id: "warranty",
    title: "8. Disclaimer and liability",
    paragraphs: [
      "The Service is provided “as is” without warranties of any kind, express or implied. To the maximum extent permitted by law, we are not liable for indirect, incidental or consequential damages, or for lost profits, data or goodwill arising from your use of the Service.",
      "Our total aggregate liability for any claim relating to the Service is limited to the amount you paid us in the twelve months preceding the claim (or $50 if you have paid nothing).",
    ],
  },
  {
    id: "termination",
    title: "9. Termination",
    paragraphs: [
      "You may delete your account at any time. We may suspend or terminate accounts that violate these Terms, create risk for other users, or where required by law. Upon termination we will delete your personal data as described in our Privacy Policy.",
    ],
  },
  {
    id: "changes",
    title: "10. Changes to these terms",
    paragraphs: [
      "We may revise these Terms from time to time. Material changes will be announced in-app or by email. Continued use after the effective date constitutes acceptance of the revised Terms.",
    ],
  },
  {
    id: "law",
    title: "11. Governing law",
    paragraphs: [
      "These Terms are governed by the laws applicable at our principal place of business, without regard to conflict-of-law rules. If any provision is found unenforceable, the remaining provisions stay in effect.",
    ],
  },
  {
    id: "contact",
    title: "12. Contact",
    paragraphs: [
      "Questions about these Terms can be raised through the project repository at github.com/cybervault-Hacky/Youtube-manager.",
    ],
  },
];

export default function TermsPage() {
  return (
    <section className="mx-auto max-w-3xl px-5 py-16 lg:px-8">
      <p className="overline">Legal</p>
      <h1 className="mt-3 text-3xl font-semibold tracking-tight text-gradient sm:text-4xl">
        Terms of Service
      </h1>
      <p className="mt-3 text-sm text-zinc-500">Last updated: December 20, 2026</p>

      <div className="mt-10 space-y-9">
        {SECTIONS.map((s) => (
          <div key={s.id} id={s.id} className="scroll-mt-24">
            <h2 className="text-lg font-semibold tracking-tight text-zinc-100">{s.title}</h2>
            <div className="mt-3 space-y-3">
              {s.paragraphs.map((p) => (
                <p key={p.slice(0, 40)} className="text-sm leading-relaxed text-zinc-400">
                  {p}
                </p>
              ))}
              {s.bullets && (
                <ul className="space-y-2">
                  {s.bullets.map((b) => (
                    <li
                      key={b.slice(0, 40)}
                      className="flex items-start gap-2.5 text-sm leading-relaxed text-zinc-400"
                    >
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent-500/70" />
                      {b}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        ))}
      </div>

      <div className="mt-12 rounded-xl border border-white/8 bg-ink-850 p-5 text-sm text-zinc-500">
        Also see our{" "}
        <Link href="/privacy" className="text-accent-400 underline-offset-2 hover:underline">
          Privacy Policy
        </Link>{" "}
        for how we handle your data.
      </div>
    </section>
  );
}
