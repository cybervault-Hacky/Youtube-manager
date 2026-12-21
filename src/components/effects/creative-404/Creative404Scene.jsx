"use client";

import dynamic from "next/dynamic";

const Scene = dynamic(() => import("./Scene"), { ssr: false });

export function Creative404Scene() {
  return <div aria-hidden className="pointer-events-none absolute inset-0 opacity-75"><Scene /></div>;
}
