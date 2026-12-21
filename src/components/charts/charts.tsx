"use client";

import { useId, useMemo, useState } from "react";
import { cn } from "@/lib/utils";

/* ── Shared ───────────────────────────────────────────────────────────────── */

export type ChartFormat = "plain" | "actions" | "views" | "comments";

/** Server-safe value formatter (string enum so it can cross the RSC boundary). */
function formatValue(kind: ChartFormat, n: number): string {
  switch (kind) {
    case "actions":
      return `${n} action${n === 1 ? "" : "s"}`;
    case "views":
      return `${compact(n)} views`;
    case "comments":
      return `${compact(n)} comments`;
    default:
      return `${n}`;
  }
}

function compact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return `${n}`;
}

function smoothPath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return "";
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i - 1] ?? points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2] ?? p2;
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${p2.x} ${p2.y}`;
  }
  return d;
}

function Tooltip({
  x,
  y,
  children,
}: {
  x: number;
  y: number;
  children: React.ReactNode;
}) {
  return (
    <div
      className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full rounded-lg border border-white/12 bg-ink-750 px-2.5 py-1.5 text-[11px] shadow-xl shadow-black/50"
      style={{ left: `${x}%`, top: y }}
    >
      {children}
    </div>
  );
}

/* ── Area chart ───────────────────────────────────────────────────────────── */

export interface AreaPoint {
  label: string;
  value: number;
}

export function AreaChart({
  data,
  height = 220,
  format = "plain",
  className,
  accent = "#ff3b4e",
}: {
  data: AreaPoint[];
  height?: number;
  format?: ChartFormat;
  className?: string;
  accent?: string;
}) {
  const gid = useId().replace(/:/g, "");
  const [hover, setHover] = useState<number | null>(null);

  const W = 720;
  const H = height;
  const PAD = { top: 18, right: 8, bottom: 26, left: 8 };

  const { points, path, area, max, min } = useMemo(() => {
    const values = data.map((d) => d.value);
    const maxV = Math.max(...values, 1);
    const minV = Math.min(...values, 0);
    const span = maxV - minV || 1;
    const innerW = W - PAD.left - PAD.right;
    const innerH = H - PAD.top - PAD.bottom;
    const pts = data.map((d, i) => ({
      x: PAD.left + (data.length === 1 ? innerW / 2 : (i / (data.length - 1)) * innerW),
      y: PAD.top + innerH - ((d.value - minV) / span) * innerH,
    }));
    const p = smoothPath(pts);
    const a = pts.length
      ? `${p} L ${pts[pts.length - 1].x} ${H - PAD.bottom} L ${pts[0].x} ${H - PAD.bottom} Z`
      : "";
    return { points: pts, path: p, area: a, max: maxV, min: minV };
  }, [data, H]);

  const hoverIndex = hover;

  return (
    <div className={cn("relative w-full", className)}>
      {hoverIndex !== null && data[hoverIndex] && (
        <Tooltip
          x={(points[hoverIndex].x / W) * 100}
          y={points[hoverIndex].y - 6}
        >
          <span className="text-zinc-500">{data[hoverIndex].label}</span>{" "}
          <span className="font-semibold text-white">
            {formatValue(format, data[hoverIndex].value)}
          </span>
        </Tooltip>
      )}
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full"
        style={{ height: "auto", display: "block" }}
        role="img"
        aria-label="Trend chart"
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const px = ((e.clientX - rect.left) / rect.width) * W;
          let nearest = 0;
          let best = Infinity;
          points.forEach((p, i) => {
            const d = Math.abs(p.x - px);
            if (d < best) {
              best = d;
              nearest = i;
            }
          });
          setHover(nearest);
        }}
      >
        <defs>
          <linearGradient id={`fill-${gid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={accent} stopOpacity="0.28" />
            <stop offset="100%" stopColor={accent} stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* horizontal grid */}
        {[0.25, 0.5, 0.75].map((t) => {
          const y = PAD.top + (H - PAD.top - PAD.bottom) * t;
          return (
            <line
              key={t}
              x1={PAD.left}
              x2={W - PAD.right}
              y1={y}
              y2={y}
              stroke="rgba(255,255,255,0.05)"
              strokeDasharray="3 5"
            />
          );
        })}

        <path d={area} fill={`url(#fill-${gid})`} className="anim-fade-in" />
        <path
          key={path}
          d={path}
          fill="none"
          stroke={accent}
          strokeWidth="2.5"
          strokeLinecap="round"
          className="chart-line"
        />

        {hoverIndex !== null && points[hoverIndex] && (
          <>
            <line
              x1={points[hoverIndex].x}
              x2={points[hoverIndex].x}
              y1={PAD.top}
              y2={H - PAD.bottom}
              stroke="rgba(255,255,255,0.18)"
            />
            <circle
              cx={points[hoverIndex].x}
              cy={points[hoverIndex].y}
              r="4.5"
              fill={accent}
              stroke="#0a0a0c"
              strokeWidth="2"
            />
          </>
        )}

        {/* x labels: first, middle, last */}
        {data.length > 0 &&
          [0, Math.floor((data.length - 1) / 2), data.length - 1]
            .filter((v, i, arr) => arr.indexOf(v) === i)
            .map((i) => (
              <text
                key={i}
                x={points[i]?.x ?? 0}
                y={H - 6}
                textAnchor={i === 0 ? "start" : i === data.length - 1 ? "end" : "middle"}
                fill="#5c5c68"
                fontSize="11"
                fontFamily="var(--font-mono)"
              >
                {data[i].label}
              </text>
            ))}
        <text
          x={PAD.left + 4}
          y={PAD.top + 2}
          fill="#5c5c68"
          fontSize="11"
          fontFamily="var(--font-mono)"
          textAnchor="start"
        >
          {formatValue(format, max)}
        </text>
      </svg>
    </div>
  );
}

/* ── Bar chart ────────────────────────────────────────────────────────────── */

export function BarChart({
  data,
  height = 180,
  format = "plain",
  className,
}: {
  data: AreaPoint[];
  height?: number;
  format?: ChartFormat;
  className?: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(...data.map((d) => d.value), 1);

  return (
    <div className={cn("relative w-full", className)}>
      {hover !== null && data[hover] && (
        <Tooltip x={((hover + 0.5) / data.length) * 100} y={8}>
          <span className="text-zinc-500">{data[hover].label}</span>{" "}
          <span className="font-semibold text-white">
            {formatValue(format, data[hover].value)}
          </span>
        </Tooltip>
      )}
      <div
        className="flex items-end gap-1.5"
        style={{ height }}
        onMouseLeave={() => setHover(null)}
      >
        {data.map((d, i) => (
          <div
            key={`${d.label}-${i}`}
            className="group relative flex h-full flex-1 items-end"
            onMouseEnter={() => setHover(i)}
          >
            <div
              className="chart-bar w-full rounded-t-md transition-colors"
              style={{
                height: `${Math.max(4, (d.value / max) * 100)}%`,
                animationDelay: `${i * 45}ms`,
                background:
                  hover === i
                    ? "linear-gradient(180deg, #ff6d7c, #e52034)"
                    : "linear-gradient(180deg, rgba(255,109,124,0.75), rgba(229,32,52,0.35))",
              }}
            />
          </div>
        ))}
      </div>
      <div className="mt-2 flex justify-between font-mono text-[10px] text-zinc-600">
        <span>{data[0]?.label}</span>
        <span>{data[data.length - 1]?.label}</span>
      </div>
    </div>
  );
}

/* ── Donut ────────────────────────────────────────────────────────────────── */

export interface DonutSegment {
  label: string;
  value: number;
  color: string;
}

export function Donut({
  segments,
  size = 180,
  centerLabel,
  centerValue,
  className,
}: {
  segments: DonutSegment[];
  size?: number;
  centerLabel?: string;
  centerValue?: string;
  className?: string;
}) {
  const total = segments.reduce((s, seg) => s + seg.value, 0) || 1;
  const r = 70;
  const c = 2 * Math.PI * r;
  let offset = 0;

  return (
    <div className={cn("flex flex-col items-center gap-5 sm:flex-row sm:gap-6", className)}>
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <svg viewBox="0 0 180 180" width={size} height={size} className="-rotate-90">
          <circle cx="90" cy="90" r={r} fill="none" stroke="rgba(255,255,255,0.05)" strokeWidth="16" />
          {segments.map((seg) => {
            const frac = seg.value / total;
            const dash = frac * c;
            const el = (
              <circle
                key={seg.label}
                cx="90"
                cy="90"
                r={r}
                fill="none"
                stroke={seg.color}
                strokeWidth="16"
                strokeDasharray={`${dash} ${c - dash}`}
                strokeDashoffset={-offset}
                strokeLinecap="butt"
                className="transition-all duration-500"
              >
                <title>{`${seg.label}: ${seg.value}`}</title>
              </circle>
            );
            offset += dash;
            return el;
          })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-2xl font-semibold tracking-tight text-white">{centerValue}</span>
          <span className="mt-0.5 text-[11px] uppercase tracking-wider text-zinc-500">
            {centerLabel}
          </span>
        </div>
      </div>
      <ul className="w-full space-y-2.5">
        {segments.map((seg) => (
          <li key={seg.label} className="flex items-center justify-between gap-4 text-[13px]">
            <span className="flex items-center gap-2.5 text-zinc-400">
              <span
                className="h-2.5 w-2.5 rounded-sm"
                style={{ background: seg.color }}
                aria-hidden
              />
              {seg.label}
            </span>
            <span className="font-medium tabular-nums text-zinc-200">
              {Math.round((seg.value / total) * 100)}%
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
