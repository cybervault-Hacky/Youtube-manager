"use client";

import { useEffect, useState } from "react";
import Cursor from "./Cursor";

export function BlendCursor() {
  const [active, setActive] = useState(false);
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
    const update = (event: MouseEvent) => {
      setActive(Boolean((event.target as HTMLElement | null)?.closest?.("a, button, [data-blend-cursor]")));
    };
    document.addEventListener("mouseover", update, { passive: true });
    return () => document.removeEventListener("mouseover", update);
  }, []);
  if (!mounted) return null;
  return <div className="pointer-events-none hidden md:block"><Cursor isActive={active} /></div>;
}
