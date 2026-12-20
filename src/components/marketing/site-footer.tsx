import Link from "next/link";
import { Github, Youtube } from "@/components/brand/icons";
import { Logo } from "@/components/brand/logo";

const COLUMNS: Array<{ title: string; links: Array<{ href: string; label: string }> }> = [
  {
    title: "Product",
    links: [
      { href: "/features", label: "Features" },
      { href: "/pricing", label: "Pricing" },
      { href: "/register", label: "Get started" },
      { href: "/login", label: "Sign in" },
    ],
  },
  {
    title: "Platform",
    links: [
      { href: "/features#comments", label: "Comment Manager" },
      { href: "/features#automation", label: "Automation" },
      { href: "/features#analytics", label: "Analytics" },
      { href: "/features#security", label: "Security" },
    ],
  },
  {
    title: "Legal",
    links: [
      { href: "/privacy", label: "Privacy Policy" },
      { href: "/terms", label: "Terms of Service" },
    ],
  },
];

export function SiteFooter() {
  return (
    <footer className="relative border-t border-white/8 bg-ink-950">
      <div className="mx-auto max-w-6xl px-5 py-14 lg:px-8">
        <div className="grid gap-10 md:grid-cols-[1.4fr_repeat(3,1fr)]">
          <div>
            <Link href="/" aria-label="AI YouTube Manager home">
              <Logo />
            </Link>
            <p className="mt-4 max-w-xs text-sm leading-relaxed text-zinc-500">
              AI-powered comment management for YouTube creators. Your channel, your AI
              API key, your rules.
            </p>
            <div className="mt-5 flex items-center gap-2">
              <a
                href="https://github.com/cybervault-Hacky/Youtube-manager"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="GitHub repository"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 text-zinc-500 transition hover:border-white/25 hover:text-zinc-200"
              >
                <Github size={16} />
              </a>
              <a
                href="https://www.youtube.com"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="YouTube"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 text-zinc-500 transition hover:border-white/25 hover:text-zinc-200"
              >
                <Youtube size={16} />
              </a>
            </div>
          </div>

          {COLUMNS.map((col) => (
            <nav key={col.title} aria-label={col.title}>
              <h3 className="font-mono text-[11px] uppercase tracking-[0.18em] text-zinc-600">
                {col.title}
              </h3>
              <ul className="mt-4 space-y-2.5">
                {col.links.map((link) => (
                  <li key={link.href + link.label}>
                    <Link
                      href={link.href}
                      className="text-sm text-zinc-500 transition-colors hover:text-zinc-200"
                    >
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>

        <div className="mt-12 flex flex-col items-start justify-between gap-4 border-t border-white/8 pt-6 sm:flex-row sm:items-center">
          <p className="text-xs text-zinc-600">
            © {new Date().getFullYear()} AI YouTube Manager. All rights reserved.
          </p>
          <p className="flex items-center gap-2 text-xs text-zinc-600">
            <span className="live-dot inline-block h-1.5 w-1.5 rounded-full bg-ok-400" />
            All systems operational
          </p>
        </div>
      </div>
    </footer>
  );
}
