import Link from "next/link";
import { Compass, ArrowRight } from "lucide-react";
import { Logo } from "@/components/brand/logo";

export default function NotFound() {
  return (
    <div className="relative flex min-h-dvh flex-col items-center justify-center overflow-hidden px-5 text-center">
      <div aria-hidden className="bg-grid bg-grid-fade absolute inset-0" />
      <div aria-hidden className="glow glow-red left-1/2 top-[-160px] h-80 w-[560px] -translate-x-1/2 opacity-70" />

      <div className="relative">
        <Link href="/" aria-label="AI YouTube Manager home" className="inline-block">
          <Logo />
        </Link>
        <p className="mt-10 font-mono text-7xl font-semibold tracking-tight text-gradient sm:text-8xl">
          404
        </p>
        <h1 className="mt-3 text-xl font-semibold tracking-tight text-white">
          This page doesn't exist
        </h1>
        <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-zinc-500">
          The link may be outdated, or the page was moved. Let's get you back to your
          comment workspace.
        </p>
        <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <Link href="/" className="btn btn-primary h-11 px-6">
            Back to home
            <ArrowRight size={15} />
          </Link>
          <Link href="/dashboard" className="btn btn-secondary h-11 px-5">
            <Compass size={15} />
            Open dashboard
          </Link>
        </div>
      </div>
    </div>
  );
}
