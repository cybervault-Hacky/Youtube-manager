import type { Metadata, Viewport } from "next";
import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import { ToastProvider } from "@/components/ui/toast";
import "./globals.css";

const siteUrl = (process.env.SITE_URL || "http://localhost:3000").replace(/\/$/, "");

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "AI YouTube Manager — Your YouTube Channel. Your AI. Your Rules.",
    template: "%s · AI YouTube Manager",
  },
  description:
    "Connect your YouTube channels, bring your own AI API key, and let AI manage your comments — drafts, replies, moderation and analytics in one premium workspace.",
  keywords: [
    "YouTube comment manager",
    "AI replies",
    "YouTube automation",
    "creator tools",
    "AI YouTube manager",
  ],
  openGraph: {
    type: "website",
    siteName: "AI YouTube Manager",
    title: "AI YouTube Manager — Your YouTube Channel. Your AI. Your Rules.",
    description:
      "Automatic comment management and AI-powered replies for YouTube creators.",
    url: siteUrl,
  },
  twitter: {
    card: "summary_large_image",
    title: "AI YouTube Manager",
    description: "Automatic comment management and AI-powered replies for YouTube creators.",
  },
};

export const viewport: Viewport = {
  themeColor: "#050506",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body className="min-h-dvh bg-ink-950 text-zinc-100 antialiased">
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
