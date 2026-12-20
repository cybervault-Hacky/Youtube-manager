import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description:
    "How AI YouTube Manager collects, uses, stores and protects your data — including API keys, YouTube channel access and cookies.",
};

const SECTIONS: Array<{ id: string; title: string; paragraphs: string[]; bullets?: string[] }> = [
  {
    id: "overview",
    title: "1. Overview",
    paragraphs: [
      "This Privacy Policy explains how AI YouTube Manager (“the Service”, “we”, “us”) handles information when you create an account, connect a YouTube channel, or use the application to manage comments. By using the Service you agree to the practices described here.",
      "We designed the Service around data minimisation: we only request the information needed to operate your workspace, and we never sell personal data.",
    ],
  },
  {
    id: "collect",
    title: "2. Information we collect",
    paragraphs: ["We collect the following categories of information:"],
    bullets: [
      "Account information — your name, email address and password (stored by Supabase Auth; we never see your password in plaintext).",
      "Channel information — channel name, handle, subscriber count and identifiers obtained through Google's YouTube API when you connect a channel.",
      "AI provider credentials — API keys you choose to provide, encrypted at rest with AES-256-GCM and never displayed in full after entry.",
      "Comment and activity data — comments you manage, replies generated or sent, and an audit log of actions taken in your workspace.",
      "Technical data — session cookie identifier, timestamps and basic request metadata used for security and abuse prevention.",
    ],
  },
  {
    id: "use",
    title: "3. How we use your information",
    paragraphs: [
      "We use your information to provide the Service: authenticating you, syncing channels you connect, generating AI replies with the provider and key you select, applying your automation rules, and displaying analytics and activity history.",
      "We may use your email to send transactional messages (security alerts, connection confirmations). Product updates are optional and controlled in Account Settings.",
    ],
  },
  {
    id: "youtube",
    title: "4. YouTube and Google API data",
    paragraphs: [
      "Channel connection uses Google's official OAuth 2.0 flow. We request the YouTube read and comment-management scopes necessary to list channels, read comments and post replies you approve.",
      "Use and transfer of information received from Google APIs to any other app adheres to Google API Services User Data Policy, including the Limited Use requirements.",
      "Disconnecting a channel in the Service revokes our Google grant immediately and deletes the stored channel record, encrypted tokens and associated comments. You can also revoke access at https://myaccount.google.com/permissions.",
    ],
  },
  {
    id: "sharing",
    title: "5. Sharing and processors",
    paragraphs: [
      "We do not sell your personal data. Data is shared only with the processors required to run the Service: our hosting provider, the AI provider you configure (OpenAI, Anthropic or Google Gemini — your prompt content is sent there to generate replies), and Google (when you connect a channel).",
      "We may disclose information if required by law or to protect the rights, safety and property of our users.",
    ],
  },
  {
    id: "security",
    title: "6. Security",
    paragraphs: [
      "Passwords are handled by Supabase Auth (bcrypt hashing; we never see them in plaintext). API keys and OAuth tokens are encrypted with AES-256-GCM at rest and every database table is protected by Row Level Security. Sessions use httpOnly, SameSite cookies with server-side verification on every request. Access to production data is restricted and audited.",
      "No system is perfectly secure; if we become aware of a breach affecting your data we will notify you without undue delay.",
    ],
  },
  {
    id: "retention",
    title: "7. Retention and deletion",
    paragraphs: [
      "We keep account data for as long as your account exists. You can delete your account at any time from Account Settings — this permanently removes your profile, channels, keys, comments and activity history from our systems.",
      "Backup copies may persist for a short rolling period before being overwritten.",
    ],
  },
  {
    id: "rights",
    title: "8. Your rights",
    paragraphs: [
      "Depending on your jurisdiction (GDPR, CCPA and similar laws), you may have the right to access, correct, export or delete your personal data, and to object to or restrict certain processing. Requests can be made from Account Settings or by contacting us.",
    ],
  },
  {
    id: "cookies",
    title: "9. Cookies",
    paragraphs: [
      "We use a single essential session cookie to keep you signed in. We do not use third-party advertising or tracking cookies on the Service.",
    ],
  },
  {
    id: "children",
    title: "10. Children",
    paragraphs: [
      "The Service is not directed at children under 13, and we do not knowingly collect their information.",
    ],
  },
  {
    id: "changes",
    title: "11. Changes to this policy",
    paragraphs: [
      "We may update this policy as the Service evolves. Material changes will be announced in-app or by email. The “Last updated” date below reflects the latest revision.",
    ],
  },
  {
    id: "contact",
    title: "12. Contact",
    paragraphs: [
      "Questions about this policy can be raised through the project repository at github.com/cybervault-Hacky/Youtube-manager or via the support channel listed in your account emails.",
    ],
  },
];

export default function PrivacyPage() {
  return (
    <section className="mx-auto max-w-3xl px-5 py-16 lg:px-8">
      <p className="overline">Legal</p>
      <h1 className="mt-3 text-3xl font-semibold tracking-tight text-gradient sm:text-4xl">
        Privacy Policy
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
        See something that needs clarifying? Read our{" "}
        <Link href="/terms" className="text-accent-400 underline-offset-2 hover:underline">
          Terms of Service
        </Link>{" "}
        or explore the{" "}
        <Link href="/features" className="text-accent-400 underline-offset-2 hover:underline">
          feature overview
        </Link>
        .
      </div>
    </section>
  );
}
