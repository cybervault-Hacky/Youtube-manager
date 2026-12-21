"use client";

/**
 * Activity history — real events only (server-side pagination, date range,
 * channel and category filters). Loading, empty and error states throughout.
 */

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Inbox,
  MessageSquare,
  PencilLine,
  PlusCircle,
  RefreshCw,
  Send,
  ShieldAlert,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  XCircle,
} from "lucide-react";
import { Segmented } from "@/components/ui/interactive";
import { EmptyState } from "@/components/ui/feedback";

interface ChannelOption {
  id: string;
  title: string;
}

interface ActivityEvent {
  id: string;
  type: string;
  title: string;
  detail: string | null;
  createdAt: string;
  channelId?: string | null;
}

interface ActivityPayload {
  events: ActivityEvent[];
  total: number;
  page: number;
  pageSize: number;
}

const CATEGORY_META: Record<
  string,
  { icon: React.ElementType; className: string; label?: string }
> = {
  // Comment lifecycle
  "comment.detected": { icon: Inbox, className: "bg-sky-500/12 text-sky-400" },
  "comment.sync": { icon: PlusCircle, className: "bg-emerald-500/12 text-emerald-400" },
  "comment.classify": { icon: Sparkles, className: "bg-blue-500/12 text-blue-400" },
  "comment.skip": { icon: Ban, className: "bg-zinc-500/12 text-zinc-400" },
  "comment.resolve": { icon: CheckCircle2, className: "bg-emerald-500/12 text-emerald-400" },
  // Replies
  "reply.generate": { icon: Sparkles, className: "bg-purple-500/12 text-purple-400" },
  "reply.regenerate": { icon: RefreshCw, className: "bg-purple-500/12 text-purple-400" },
  "reply.edit": { icon: PencilLine, className: "bg-amber-500/12 text-amber-400" },
  "reply.approve": { icon: ThumbsUp, className: "bg-emerald-500/12 text-emerald-400" },
  "reply.publish": { icon: Send, className: "bg-accent-500/15 text-accent-400" },
  "reply.reject": { icon: ThumbsDown, className: "bg-rose-500/12 text-rose-400" },
  // Automation
  "automation.start": { icon: RefreshCw, className: "bg-emerald-500/12 text-emerald-400" },
  "automation.stop": { icon: ShieldAlert, className: "bg-amber-500/12 text-amber-400", label: "Paused" },
  "automation.resume": { icon: RefreshCw, className: "bg-emerald-500/12 text-emerald-400" },
  "automation.recover": { icon: RefreshCw, className: "bg-teal-500/12 text-teal-400", label: "Recovered" },
  "automation.error": { icon: AlertTriangle, className: "bg-amber-500/12 text-amber-400" },
  "automation.update": { icon: PencilLine, className: "bg-zinc-500/12 text-zinc-400" },
  // Account / channels (recorded by real auth + OAuth flows)
  "account.register": { icon: Inbox, className: "bg-blue-500/12 text-blue-400" },
  "account.login": { icon: Inbox, className: "bg-zinc-500/12 text-zinc-400" },
  "account.update": { icon: PencilLine, className: "bg-zinc-500/12 text-zinc-400" },
  "oauth.connect": { icon: CheckCircle2, className: "bg-emerald-500/12 text-emerald-400" },
  "channel.add": { icon: PlusCircle, className: "bg-emerald-500/12 text-emerald-400" },
  "channel.remove": { icon: XCircle, className: "bg-rose-500/12 text-rose-400" },
  // Personality
  "personality.update": { icon: PencilLine, className: "bg-blue-500/12 text-blue-400" },
  "personality.preview": { icon: Sparkles, className: "bg-purple-500/12 text-purple-400" },
  // API errors
  "api.error": { icon: XCircle, className: "bg-red-500/12 text-red-400" },
};

const GROUPS = [
  { value: "all", label: "All" },
  { value: "comment", label: "Comments" },
  { value: "reply", label: "Replies" },
  { value: "automation", label: "Automation" },
  { value: "api", label: "Errors" },
];

const PAGE_SIZE = 25;

function dayOf(iso: string): string {
  return iso.slice(0, 10);
}

function prettyDay(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  return d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
}

function relativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const min = Math.floor(diffMs / 60000);
  if (min < 1) return "just now";
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const day = Math.floor(hr / 24);
  if (day < 30) return `${day}d ago`;
  return new Date(iso).toLocaleDateString();
}

export function ActivityClient({ channels }: { channels: ChannelOption[] }) {
  const [group, setGroup] = useState("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [channelId, setChannelId] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<ActivityPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
      if (group !== "all") params.set("type", group);
      if (channelId) params.set("channelId", channelId);
      if (from) params.set("from", `${from}T00:00:00.000Z`);
      if (to) params.set("to", `${to}T23:59:59.999Z`);
      const res = await fetch(`/api/activity?${params.toString()}`);
      const json = (await res.json()) as ActivityPayload & { error?: string };
      if (!res.ok) throw new Error(json.error ?? `Request failed (${res.status})`);
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load activity.");
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [group, channelId, from, to, page]);

  // New filter → back to page 1.
  useEffect(() => {
    if (page !== 1) setPage(1);
  }, [group, channelId, from, to, page]);

  useEffect(() => {
    void load();
  }, [load]);

  // Server-side pagination window.
  const total = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const hasPrev = page > 1;
  const hasNext = page < totalPages;

  // Group consecutive days (events arrive newest-first per page).
  const days: Array<{ day: string; events: ActivityEvent[] }> = [];
  for (const ev of data?.events ?? []) {
    const day = dayOf(ev.createdAt);
    const last = days[days.length - 1];
    if (last && last.day === day) last.events.push(ev);
    else days.push({ day, events: [ev] });
  }

  return (
    <div className="space-y-5">
      {/* Category + channel + date range filters */}
      <div className="flex flex-wrap items-center gap-3">
        <Segmented value={group} onChange={(v) => setGroup(v)} options={GROUPS} />
        <select
          aria-label="Filter by channel"
          value={channelId}
          onChange={(e) => setChannelId(e.target.value)}
          className="h-8 min-w-[180px] rounded-lg border border-white/10 bg-black/30 px-2.5 text-[13px] text-zinc-200 outline-none transition-colors focus:border-accent-500/50"
        >
          <option value="">All channels</option>
          {channels.map((ch) => (
            <option key={ch.id} value={ch.id}>
              {ch.title}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-1.5 text-[12.5px] text-zinc-500">
          From
          <input
            type="date"
            aria-label="From date"
            value={from}
            max={to || undefined}
            onChange={(e) => setFrom(e.target.value)}
            className="h-8 rounded-lg border border-white/10 bg-black/30 px-2 text-[13px] text-zinc-200 outline-none transition-colors focus:border-accent-500/50"
          />
        </label>
        <label className="flex items-center gap-1.5 text-[12.5px] text-zinc-500">
          To
          <input
            type="date"
            aria-label="To date"
            value={to}
            min={from || undefined}
            onChange={(e) => setTo(e.target.value)}
            className="h-8 rounded-lg border border-white/10 bg-black/30 px-2 text-[13px] text-zinc-200 outline-none transition-colors focus:border-accent-500/50"
          />
        </label>
        {(from || to || channelId || group !== "all") && (
          <button
            type="button"
            onClick={() => {
              setFrom("");
              setTo("");
              setChannelId("");
              setGroup("all");
            }}
            className="text-[12.5px] text-zinc-500 underline-offset-2 transition-colors hover:text-zinc-300 hover:underline"
          >
            Clear filters
          </button>
        )}
      </div>

      {error && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-500/25 bg-red-500/[0.07] px-4 py-3">
          <p className="text-[13px] text-red-300">{error}</p>
          <button
            type="button"
            onClick={() => void load()}
            className="rounded-lg border border-red-500/30 px-3 py-1.5 text-[13px] text-red-200 transition-colors hover:bg-red-500/15"
          >
            Retry
          </button>
        </div>
      )}

      {loading && !error && (
        <div className="space-y-3" aria-busy="true" aria-label="Loading activity">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="card animate-pulse px-4 py-3.5">
              <div className="h-3.5 w-2/3 rounded bg-white/[0.06]" />
              <div className="mt-2.5 h-3 w-1/3 rounded bg-white/[0.04]" />
            </div>
          ))}
        </div>
      )}

      {!loading && !error && data && data.events.length === 0 && (
        <EmptyState
          icon={<Inbox className="size-5" />}
          title="No activity recorded yet"
          description="Every sync, AI decision, reply and publish from your real workflow will be logged here — nothing on this page is simulated."
        />
      )}

      {!loading && !error && data && data.events.length > 0 && (
        <>
          <div className="space-y-4">
            {days.map(({ day, events }) => (
              <div key={day}>
                <div className="mb-3 flex items-center gap-3">
                  <p className="text-[11.5px] font-medium uppercase tracking-[0.18em] text-zinc-600">
                    {prettyDay(day)}
                  </p>
                  <div className="h-px flex-1 bg-white/[0.05]" />
                </div>
                <div className="space-y-2.5">
                  {events.map((ev) => {
                    const meta = CATEGORY_META[ev.type] ?? {
                      icon: MessageSquare,
                      className: "bg-zinc-500/12 text-zinc-400",
                    };
                    const Icon = meta.icon;
                    return (
                      <article
                        key={ev.id}
                        className="group flex items-start gap-3 rounded-xl border border-white/[0.06] bg-white/[0.015] px-4 py-3.5 transition-colors hover:border-white/[0.1] hover:bg-white/[0.03]"
                      >
                        <div
                          className={`flex size-8 shrink-0 items-center justify-center rounded-lg ${meta.className}`}
                          aria-hidden
                        >
                          <Icon className="size-4" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                            <h3 className="text-[13.5px] font-medium leading-snug text-zinc-100">
                              {meta.label && <span className="text-zinc-400">{meta.label} — </span>}
                              {ev.title}
                            </h3>
                            <span className="shrink-0 font-mono text-[10.5px] text-zinc-700">
                              {ev.type}
                            </span>
                          </div>
                          {ev.detail && (
                            <p className="mt-1 break-words text-[12.5px] leading-relaxed text-zinc-500">
                              {ev.detail}
                            </p>
                          )}
                        </div>
                        <time
                          suppressHydrationWarning
                          title={new Date(ev.createdAt).toLocaleString()}
                          className="shrink-0 pt-0.5 text-[11.5px] text-zinc-600"
                        >
                          {relativeTime(ev.createdAt)}
                        </time>
                      </article>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          {/* Server-side pagination */}
          <nav className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-4" aria-label="Activity pages">
            <p className="text-[12.5px] text-zinc-500">
              {total.toLocaleString()} event{total === 1 ? "" : "s"} in scope · page {page} of {totalPages}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={!hasPrev || loading}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/10 px-3 text-[13px] text-zinc-300 transition-colors hover:bg-white/[0.04] disabled:opacity-40 disabled:hover:bg-transparent"
              >
                <ChevronLeft className="size-3.5" /> Previous
              </button>
              <button
                type="button"
                onClick={() => setPage((p) => p + 1)}
                disabled={!hasNext || loading}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/10 px-3 text-[13px] text-zinc-300 transition-colors hover:bg-white/[0.04] disabled:opacity-40 disabled:hover:bg-transparent"
              >
                Next <ChevronRight className="size-3.5" />
              </button>
            </div>
          </nav>
        </>
      )}
    </div>
  );
}
