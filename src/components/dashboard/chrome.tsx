"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Bell, ChevronsUpDown, KeyRound, LogOut, Settings, UserCog } from "lucide-react";
import AwwwardsMenu from "@/components/dashboard/awwwards-menu/Header";
import { Avatar } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

const TITLES: Record<string, string> = {
  "/dashboard": "Overview",
  "/dashboard/channels": "My YouTube Channels",
  "/dashboard/comments": "Comment Manager",
  "/dashboard/personality": "AI Personality",
  "/dashboard/automation": "Automation Settings",
  "/dashboard/analytics": "Analytics",
  "/dashboard/api-settings": "AI API Settings",
  "/dashboard/activity": "Activity History",
  "/dashboard/notifications": "Notifications",
  "/dashboard/settings": "Account Settings",
};

export function DashboardChrome({
  user,
  unread,
  children,
}: {
  user: { id: string; name: string; email: string };
  unread: number;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const title = useMemo(() => TITLES[pathname] ?? "Dashboard", [pathname]);

  useEffect(() => setMenuOpen(false), [pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    const onDoc = (event: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setMenuOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("pointerdown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  async function logout() {
    setLoggingOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      router.push("/");
      router.refresh();
    }
  }

  return (
    <div className="min-h-dvh bg-ink-950">
      <header className="sticky top-0 z-30 flex min-h-16 items-center justify-between gap-3 border-b border-white/8 bg-ink-950/90 px-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-[env(safe-area-inset-top)] pb-2 backdrop-blur-xl sm:gap-4 sm:px-6 sm:py-0">
        <div className="flex min-w-0 items-center gap-3">
          <AwwwardsMenu unread={unread} />
          <div className="min-w-0">
            <h1 className="truncate text-[15px] font-semibold tracking-tight text-white">{title}</h1>
            <p className="hidden text-[11.5px] text-zinc-600 sm:block">
              {new Date().toLocaleDateString("en-US", {
                weekday: "long",
                month: "long",
                day: "numeric",
              })}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Link
            href="/dashboard/notifications"
            aria-label={`Notifications${unread > 0 ? ` (${unread} unread)` : ""}`}
            className="relative flex h-9 w-9 items-center justify-center rounded-lg text-zinc-500 transition hover:bg-white/6 hover:text-zinc-200"
          >
            <Bell size={17} />
            {unread > 0 && <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-accent-500 ring-2 ring-ink-950" />}
          </Link>

          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => setMenuOpen((value) => !value)}
              aria-expanded={menuOpen}
              className="flex items-center gap-2.5 rounded-lg border border-white/8 bg-white/[0.03] py-1.5 pl-1.5 pr-2.5 transition hover:border-white/15"
            >
              <Avatar name={user.name} size={26} hue={350} />
              <span className="hidden max-w-[120px] truncate text-[13px] font-medium text-zinc-300 sm:block">{user.name}</span>
              <ChevronsUpDown size={13} className="text-zinc-600" />
            </button>

            {menuOpen && (
              <div className="anim-scale-in absolute right-0 top-[calc(100%+8px)] w-56 overflow-hidden rounded-xl border border-white/10 bg-ink-800 shadow-2xl shadow-black/60">
                <div className="border-b border-white/8 px-4 py-3">
                  <p className="truncate text-sm font-medium text-zinc-100">{user.name}</p>
                  <p className="truncate text-[12px] text-zinc-500">{user.email}</p>
                </div>
                <div className="p-1.5">
                  <Link href="/dashboard/settings" className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13.5px] text-zinc-400 transition hover:bg-white/6 hover:text-zinc-100">
                    <UserCog size={15} /> Account Settings
                  </Link>
                  <Link href="/dashboard/api-settings" className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13.5px] text-zinc-400 transition hover:bg-white/6 hover:text-zinc-100">
                    <KeyRound size={15} /> AI API Settings
                  </Link>
                  <button type="button" onClick={logout} disabled={loggingOut} className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13.5px] text-accent-400 transition hover:bg-accent-500/10 disabled:opacity-60">
                    <LogOut size={15} /> {loggingOut ? "Signing out…" : "Sign out"}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1600px] min-w-0 px-[max(1rem,env(safe-area-inset-left))] py-5 sm:px-6 sm:py-6 lg:px-8">{children}</main>
    </div>
  );
}
