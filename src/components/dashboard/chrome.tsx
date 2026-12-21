"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  BarChart3,
  ChevronLeft,
  ChevronRight,
  Bell,
  Bot,
  ChevronsUpDown,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageCircle,
  MessagesSquare,
  Settings,
  Sparkles,
  UserCog,
  X,
  Zap,
} from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { mountAnim, rotateX } from "@/components/marketing/sliding-menu/header/anim";
import Stairs from "@/components/marketing/sliding-menu/header/stairs";
import { Avatar } from "@/components/ui/badge";
import { cn, initials } from "@/lib/utils";

const NAV = [
  { href: "/dashboard", label: "Overview", icon: LayoutDashboard },
  { href: "/dashboard/comments", label: "Comments", icon: MessageCircle },
  { href: "/dashboard/automation", label: "Automation", icon: Zap },
  { href: "/dashboard/personality", label: "Personality", icon: Sparkles },
  { href: "/dashboard/analytics", label: "Analytics", icon: BarChart3 },
  { href: "/dashboard/activity", label: "Activity", icon: Activity },
  { href: "/dashboard/notifications", label: "Notifications", icon: Bell },
  { href: "/dashboard/channels", label: "Channels", icon: Bot },
  { href: "/dashboard/api-settings", label: "API Settings", icon: KeyRound },
  { href: "/dashboard/settings", label: "Settings", icon: Settings },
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

function StairReveal({ sequence }: { sequence: number }) {
  const [visible, setVisible] = useState(false);
  const previousSequence = useRef(sequence);
  useEffect(() => {
    if (previousSequence.current === sequence) return;
    previousSequence.current = sequence;
    setVisible(true);
    const timeout = window.setTimeout(() => setVisible(false), 760);
    return () => window.clearTimeout(timeout);
  }, [sequence]);
  return (
    <AnimatePresence>
      {visible && <Stairs />}
    </AnimatePresence>
  );
}

function SidebarNav({
  pathname,
  onNavigate,
  unread,
  collapsed = false,
}: {
  pathname: string;
  onNavigate?: () => void;
  unread: number;
  collapsed?: boolean;
}) {
  return (
    <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4" aria-label="Dashboard">
      {NAV.map((item, index) => {
        const active = item.href === "/dashboard"
          ? pathname === "/dashboard"
          : pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <motion.div key={item.href} variants={rotateX as any} {...mountAnim} custom={index} style={{ transformOrigin: "top center" }}>
            <Link
              href={item.href}
              onClick={onNavigate}
              title={collapsed ? item.label : undefined}
              aria-label={item.label}
              aria-current={active ? "page" : undefined}
              className={cn(
                "group relative flex h-11 items-center gap-3 rounded-lg px-3 text-[13.5px] transition-all duration-200",
                collapsed && "justify-center px-0",
                active ? "bg-accent-500/12 font-medium text-white" : "text-zinc-500 hover:bg-white/[0.04] hover:text-zinc-200"
              )}
            >
              {active && <motion.span layoutId="active-dashboard-nav" className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-full bg-accent-500" />}
              <item.icon size={17} className={cn("shrink-0 transition-colors", active ? "text-accent-400" : "text-zinc-600 group-hover:text-zinc-300")} />
              <AnimatePresence initial={false}>
                {!collapsed && <motion.span initial={{ opacity: 0, width: 0 }} animate={{ opacity: 1, width: "auto" }} exit={{ opacity: 0, width: 0 }} className="flex-1 overflow-hidden whitespace-nowrap">{item.label}</motion.span>}
              </AnimatePresence>
              {item.href === "/dashboard/notifications" && unread > 0 && (
                <span className={cn("flex h-5 min-w-5 items-center justify-center rounded-full bg-accent-500 px-1.5 text-[10px] font-semibold text-white", collapsed && "absolute right-1 top-1")}>{unread > 9 ? "9+" : unread}</span>
              )}
            </Link>
          </motion.div>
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
  const [collapsed, setCollapsed] = useState(false);
  const [stairSequence, setStairSequence] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const title = useMemo(() => TITLES[pathname] ?? "Dashboard", [pathname]);

  useEffect(() => {
    setMobileOpen(false);
    setMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!mobileOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [mobileOpen]);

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
      {/* Sliding-stairs inspired primary sidebar */}
      <motion.aside
        animate={{ width: collapsed ? 76 : 256 }}
        transition={{ type: "spring", stiffness: 300, damping: 32 }}
        className="fixed inset-y-0 left-0 z-40 hidden flex-col border-r border-white/8 bg-ink-900 lg:flex"
        aria-label="Primary dashboard navigation"
      >
        <StairReveal sequence={stairSequence} />
        <div className={cn("relative z-20 flex h-16 items-center border-b border-white/8 px-3", collapsed ? "justify-center" : "justify-end")}>
          <button
            type="button"
            onClick={() => {
              setCollapsed((value) => !value);
              setStairSequence((value) => value + 1);
            }}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!collapsed}
            aria-controls="dashboard-primary-nav"
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="group flex h-10 items-center justify-center gap-2 rounded-lg bg-ink-800 px-3 text-zinc-300 transition hover:bg-accent-500 hover:text-white"
          >
            {collapsed ? <ChevronRight size={17} /> : <ChevronLeft size={17} />}
            {!collapsed && <span className="text-[11px] font-semibold uppercase tracking-[0.14em]">Collapse</span>}
          </button>
        </div>
        <div id="dashboard-primary-nav" className="relative z-20 flex min-h-0 flex-1 flex-col">
          <SidebarNav pathname={pathname} unread={unread} collapsed={collapsed} />
        </div>
        <div className="border-t border-white/8 p-3">
          <div className={cn("rounded-lg border border-white/8 bg-white/[0.02] p-3", collapsed && "flex justify-center p-2")} title={collapsed ? user.email : undefined}>
            <p className={cn("flex items-center gap-2 text-[11.5px] font-medium text-zinc-400", collapsed && "justify-center")}>
              <span className="live-dot h-1.5 w-1.5 shrink-0 rounded-full bg-ok-400" />
              {!collapsed && "Workspace active"}
            </p>
            {!collapsed && <p className="mt-1 truncate text-[11px] text-zinc-600">{user.email}</p>}
          </div>
        </div>
      </motion.aside>

      {/* Mobile navigation drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }} className="fixed inset-0 z-50 lg:hidden">
            <motion.button aria-label="Close navigation drawer" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 z-0 bg-black/70 backdrop-blur-sm" onClick={() => setMobileOpen(false)} />
            <motion.aside initial={{ x: -300 }} animate={{ x: 0 }} exit={{ x: -300 }} transition={{ type: "spring", stiffness: 320, damping: 34 }} className="absolute inset-y-0 left-0 z-20 flex w-[280px] flex-col border-r border-white/8 bg-ink-900" aria-label="Primary dashboard navigation">
              <div className="flex h-16 items-center justify-end border-b border-white/8 px-5">
                <button onClick={() => setMobileOpen(false)} aria-label="Close menu" className="flex h-9 w-9 items-center justify-center rounded-lg text-zinc-500 hover:bg-white/6 hover:text-white"><X size={18} /></button>
              </div>
              <SidebarNav pathname={pathname} unread={unread} onNavigate={() => setMobileOpen(false)} />
              <div className="border-t border-white/8 p-4"><p className="text-xs text-zinc-400">{user.email}</p></div>
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main column */}
      <div className={cn("transition-[padding] duration-300", collapsed ? "lg:pl-[76px]" : "lg:pl-64")}>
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
