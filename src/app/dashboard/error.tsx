"use client";

/**
 * Dashboard error boundary — a failed page render (network, API, or bug)
 * shows an honest message with retry, without taking down the whole app.
 */
import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle, LayoutDashboard, RefreshCw } from "lucide-react";

export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[dashboard] page error:", error);
  }, [error]);

  return (
    <div className="anim-fade-in flex flex-col items-center justify-center rounded-2xl border border-white/8 bg-white/[0.015] px-6 py-16 text-center">
      <span className="flex h-12 w-12 items-center justify-center rounded-xl border border-red-500/25 bg-red-500/10 text-red-400">
        <AlertTriangle size={22} />
      </span>
      <h2 className="mt-5 text-lg font-semibold tracking-tight text-white">
        This page failed to load
      </h2>
      <p className="mt-2 max-w-md text-sm leading-relaxed text-zinc-500">
        An unexpected error occurred while rendering this dashboard page. Nothing was
        lost — retry, or pick another section from the sidebar.
      </p>
      {process.env.NODE_ENV === "development" && error.message && (
        <p className="mt-3 max-w-lg break-words rounded-lg border border-white/8 bg-white/[0.03] px-3 py-2 font-mono text-[11.5px] text-zinc-500">
          {error.message}
        </p>
      )}
      <div className="mt-6 flex flex-col gap-3 sm:flex-row">
        <button type="button" onClick={reset} className="btn btn-primary h-10 px-5 text-sm">
          <RefreshCw size={14} />
          Try again
        </button>
        <Link href="/dashboard" className="btn btn-secondary h-10 px-4 text-sm">
          <LayoutDashboard size={14} />
          Back to overview
        </Link>
      </div>
    </div>
  );
}
