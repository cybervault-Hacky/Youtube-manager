"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  BarChart3,
  Bell,
  Bot,
  ChevronsUpDown,
  Gauge,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  MessagesSquare,
  Settings,
  Sparkles,
  UserCog,
  X,
  Zap,
} from "lucide-react";
import { Youtube } from "@/components/brand/icons";
import { LogoMark } from "@/components/brand/logo";
import { Avatar } from "@/components/ui/badge";
import { cn, initials } from "@/lib/utils";

const NAV = [
  { href: "/dashboard", label: "Overview", icon: LayoutDashboard },
  { href: "/dashboard/channels", label: "My YouTube Channels", icon: Youtube },
  { href: "/dashboard/comments", label: "Comment Manager", icon: MessagesSquare },
  { href: "/dashboard/personality", label: "AI Personality", icon: Sparkles },
  { href: "/dashboard/automation", label: "Automation Settings", icon: Zap },
  { href: "/dashboard/analytics", label: "Analytics", icon: BarChart3 },
  { href: "/dashboard/api-settings", label: "AI API Settings", icon: KeyRound },
  { href: "/dashboard/activity", label: "Activity History", icon: Activity },
  { href: "/dashboard/notifications", label: "Notifications", icon: Bell },
  { href: "/dashboard/settings", label: "Account Settings", icon: Settings },
];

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

function SidebarNav({
  pathname,
  onNavigate,
  unread,
}: {
  pathname: string;
  onNavigate?: () => void;
  unread: number;
}) {
  return (
    <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4" aria-label="Dashboard">
      {NAV.map((item) => {
        const active =
          item.href === "/dashboard"
            ? pathname === "/dashboard"
            : pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            className={cn(
              "group relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-[13.5px] transition-all duration-150",
              active
                ? "bg-accent-500/12 font-medium text-white"
                : "text-zinc-500 hover:bg-white/[0.04] hover:text-zinc-200"
            )}
          >
            {active && (
              <span className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-full bg-accent-500" />
            )}
            <item.icon
              size={16.5}
              className={cn(
                "shrink-0 transition-colors",
                active ? "text-accent-400" : "text-zinc-600 group-hover:text-zinc-400"
              )}
            />
            <span className="flex-1 truncate">{item.label}</span>
            {item.href === "/dashboard/notifications" && unread > 0 && (
              <span className="flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-accent-500 px-1.5 text-[10px] font-semibold text-white">
                {unread > 9 ? "9+" : unread}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}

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
  const [mobileOpen, setMobileOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const title = useMemo(() => TITLES[pathname] ?? "Dashboard", [pathname]);

  useEffect(() => {
    setMobileOpen(false);
    setMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    const onDoc = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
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
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 flex-col border-r border-white/8 bg-ink-900 lg:flex">
        <div className="flex h-16 items-center gap-2.5 border-b border-white/8 px-5">
          <Link href="/" className="flex items-center gap-2.5" aria-label="Home">
            <LogoMark size={28} />
            <span className="text-[13.5px] font-semibold tracking-tight text-white">
              AI <span className="text-gradient-red">YouTube</span> Manager
            </span>
          </Link>
        </div>
        <SidebarNav pathname={pathname} unread={unread} />
        <div className="border-t border-white/8 p-4">
          <div className="rounded-lg border border-white/8 bg-white/[0.02] p-3">
            <p className="flex items-center gap-2 text-[11.5px] font-medium text-zinc-400">
              <span className="live-dot h-1.5 w-1.5 rounded-full bg-ok-400" />
              Workspace active
            </p>
            <p className="mt-1 truncate text-[11px] text-zinc-600">{user.email}</p>
          </div>
        </div>
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="anim-fade-in absolute inset-0 bg-black/70 backdrop-blur-sm"
            onClick={() => setMobileOpen(false)}
            aria-hidden
          />
          <div className="anim-scale-in absolute inset-y-0 left-0 flex w-[280px] flex-col border-r border-white/8 bg-ink-900">
            <div className="flex h-16 items-center justify-between border-b border-white/8 px-5">
              <Link href="/" className="flex items-center gap-2.5">
                <LogoMark size={26} />
                <span className="text-[13.5px] font-semibold text-white">AI YT Manager</span>
              </Link>
              <button
                onClick={() => setMobileOpen(false)}
                aria-label="Close menu"
                className="text-zinc-500 hover:text-white"
              >
                <X size={18} />
              </button>
            </div>
            <SidebarNav
              pathname={pathname}
              unread={unread}
              onNavigate={() => setMobileOpen(false)}
            />
          </div>
        </div>
      )}

      {/* Main column */}
      <div className="lg:pl-64">
        {/* Topbar */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-white/8 bg-ink-950/85 px-4 backdrop-blur-xl sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open menu"
              className="btn btn-ghost h-9 w-9 lg:hidden"
            >
              <Menu size={18} />
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-[15px] font-semibold tracking-tight text-white">
                {title}
              </h1>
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
              {unread > 0 && (
                <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-accent-500 ring-2 ring-ink-950" />
              )}
            </Link>

            <div className="relative" ref={menuRef}>
              <button
                type="button"
                onClick={() => setMenuOpen((v) => !v)}
                aria-expanded={menuOpen}
                className="flex items-center gap-2.5 rounded-lg border border-white/8 bg-white/[0.03] py-1.5 pl-1.5 pr-2.5 transition hover:border-white/15"
              >
                <Avatar name={user.name} size={26} hue={350} />
                <span className="hidden max-w-[120px] truncate text-[13px] font-medium text-zinc-300 sm:block">
                  {user.name}
                </span>
                <ChevronsUpDown size={13} className="text-zinc-600" />
              </button>

              {menuOpen && (
                <div className="anim-scale-in absolute right-0 top-[calc(100%+8px)] w-56 overflow-hidden rounded-xl border border-white/10 bg-ink-800 shadow-2xl shadow-black/60">
                  <div className="border-b border-white/8 px-4 py-3">
                    <p className="truncate text-sm font-medium text-zinc-100">{user.name}</p>
                    <p className="truncate text-[12px] text-zinc-500">{user.email}</p>
                  </div>
                  <div className="p-1.5">
                    <Link
                      href="/dashboard/settings"
                      className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13.5px] text-zinc-400 transition hover:bg-white/6 hover:text-zinc-100"
                    >
                      <UserCog size={15} />
                      Account Settings
                    </Link>
                    <Link
                      href="/dashboard/api-settings"
                      className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13.5px] text-zinc-400 transition hover:bg-white/6 hover:text-zinc-100"
                    >
                      <KeyRound size={15} />
                      AI API Settings
                    </Link>
                    <button
                      type="button"
                      onClick={logout}
                      disabled={loggingOut}
                      className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13.5px] text-accent-400 transition hover:bg-accent-500/10 disabled:opacity-60"
                    >
                      <LogOut size={15} />
                      {loggingOut ? "Signing out…" : "Sign out"}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-6 lg:px-8">
          {children}
        </main>
      </div>
    </div>
  );
}
