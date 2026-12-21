import { cn, initials as toInitials } from "@/lib/utils";

type Tone = "neutral" | "red" | "green" | "amber" | "blue" | "purple";

const TONES: Record<Tone, string> = {
  neutral: "bg-white/6 text-zinc-300 border-white/10",
  red: "bg-accent-500/12 text-accent-400 border-accent-500/25",
  green: "bg-ok-400/10 text-ok-400 border-ok-400/25",
  amber: "bg-warn-400/10 text-warn-400 border-warn-400/25",
  blue: "bg-info-400/10 text-info-400 border-info-400/25",
  purple: "bg-violet-400/10 text-violet-300 border-violet-400/25",
};

export function Badge({
  tone = "neutral",
  className,
  children,
  dot = false,
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & { tone?: Tone; dot?: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium tracking-wide",
        TONES[tone],
        className
      )}
      {...props}
    >
      {dot && <span className="h-1.5 w-1.5 rounded-full bg-current opacity-80" />}
      {children}
    </span>
  );
}

export function Avatar({
  name,
  hue,
  size = 36,
  src,
  className,
}: {
  name: string;
  hue?: number;
  size?: number;
  /** Real image URL (e.g. YouTube channel avatar). Falls back to initials. */
  src?: string | null;
  className?: string;
}) {
  if (src) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- remote YouTube
      // CDN thumbnails are outside next/image's optimized host list and must
      // render exactly as YouTube serves them.
      <img
        src={src}
        alt=""
        width={size}
        height={size}
        loading="lazy"
        referrerPolicy="no-referrer"
        className={cn("shrink-0 rounded-full object-cover", className)}
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white/95",
        className
      )}
      style={{
        width: size,
        height: size,
        fontSize: size * 0.36,
        background:
          hue !== undefined
            ? `linear-gradient(135deg, hsl(${hue} 70% 50%), hsl(${(hue + 40) % 360} 70% 38%))`
            : "linear-gradient(135deg, #3f3f4a, #27272f)",
      }}
    >
      {toInitials(name)}
    </span>
  );
}
