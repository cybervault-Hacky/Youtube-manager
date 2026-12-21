"use client";

/**
 * Root error boundary — catches unexpected render failures anywhere in the
 * app and offers a real recovery path (retry / go home) instead of Next's
 * default stack dump.
 */
import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle, Home, RefreshCw } from "lucide-react";

export default function RootError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[app] render error:", error);
  }, [error]);

  return (
    <div className="relative flex min-h-dvh flex-col items-center justify-center overflow-hidden px-5 text-center">
      <div aria-hidden className="bg-grid bg-grid-fade absolute inset-0" />
      <div aria-hidden className="glow glow-red left-1/2 top-[-160px] h-80 w-[560px] -translate-x-1/2 opacity-70" />
      <div className="relative w-full max-w-md">
        <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-red-500/25 bg-red-500/10 text-red-400">
          <AlertTriangle size={22} />
        </span>
        <h1 className="mt-5 text-xl font-semibold tracking-tight text-white">
          Something went wrong
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-zinc-500">
          An unexpected error interrupted this page. Your data is safe — retry, or head
          back to the dashboard.
        </p>
        {process.env.NODE_ENV === "development" && error.message && (
          <p className="mt-3 break-words rounded-lg border border-white/8 bg-white/[0.03] px-3 py-2 font-mono text-[11.5px] text-zinc-500">
            {error.message}
          </p>
        )}
        {error.digest && (
          <p className="mt-2 font-mono text-[11px] text-zinc-700">ref: {error.digest}</p>
        )}
        <div className="mt-7 flex flex-col justify-center gap-3 sm:flex-row">
          <button type="button" onClick={reset} className="btn btn-primary h-11 px-6">
            <RefreshCw size={15} />
            Try again
          </button>
          <Link href="/" className="btn btn-secondary h-11 px-5">
            <Home size={15} />
            Back to home
          </Link>
        </div>
      </div>
    </div>
  );
}
