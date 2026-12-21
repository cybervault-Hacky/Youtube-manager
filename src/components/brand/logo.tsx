import { cn } from "@/lib/utils";

export function LogoMark({ size = 32, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      className={className}
      aria-hidden
    >
      <defs>
        <linearGradient id="aym-logo-g" x1="0" y1="0" x2="32" y2="32">
          <stop stopColor="#ff5f6f" />
          <stop offset="1" stopColor="#c9182c" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill="url(#aym-logo-g)" />
      <rect
        x="0.75"
        y="0.75"
        width="30.5"
        height="30.5"
        rx="8.25"
        stroke="rgba(255,255,255,0.28)"
        strokeWidth="1.5"
      />
      <path d="M12.6 9.8v12.4l10.2-6.2-10.2-6.2z" fill="#fff" />
      <path
        d="M23.4 6.2l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7.7-1.8z"
        fill="#fff"
        opacity="0.95"
      />
    </svg>
  );
}

export function Logo({ size = 32, className }: { size?: number; className?: string }) {
  return (
    <span className={cn("flex items-center gap-2.5", className)}>
      <LogoMark size={size} />
      <span className="text-[15px] font-semibold tracking-tight text-white">
        AI <span className="text-gradient-red font-semibold">YouTube</span> Manager
      </span>
    </span>
  );
}
