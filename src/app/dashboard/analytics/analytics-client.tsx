"use client";

/**
 * Analytics — every number comes from ACTUAL database records (exact head
 * counts + real activity events + real comment rows); nothing is sampled or
 * invented. Full loading, empty and error states with retry.
 */

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, BarChart3, Inbox, RefreshCw } from "lucide-react";
import { Segmented } from "@/components/ui/interactive";
import { EmptyState } from "@/components/ui/feedback";
import { StatCard, SectionCard } from "@/components/dashboard/page-header";
import { BarChart } from "@/components/charts/charts";

interface ChannelOption {
  id: string;
  title: string;
}

interface DailyBucket {
  date: string;
  label: string;
  detected: number;
  generated: number;
  published: number;
  total: number;
}

interface AnalyticsPayload {
  totals: {
    commentsSynced: number;
    aiReplies: number;
    published: number;
    pending: number;
    skipped: number;
    failedPublishes: number;
  };
  daily: DailyBucket[];
  channels: Array<{
    channelId: string;
    title: string;
    comments: number;
    replied: number;
    skipped: number;
    published: number;
  }>;
  videos: Array<{ videoId: string; title: string; comments: number; replied: number }>;
  truncated: boolean;
  generatedAt: string;
}

const RANGES = [
  { value: "7", label: "7 days" },
  { value: "30", label: "30 days" },
  { value: "90", label: "90 days" },
  { value: "all", label: "All" },
];

function Skeleton() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Loading analytics">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="card animate-pulse p-5">
            <div className="h-3 w-24 rounded bg-white/[0.06]" />
            <div className="mt-4 h-7 w-16 rounded bg-white/[0.06]" />
            <div className="mt-3 h-3 w-32 rounded bg-white/[0.04]" />
          </div>
        ))}
      </div>
      <div className="card animate-pulse p-5">
        <div className="h-4 w-40 rounded bg-white/[0.06]" />
        <div className="mt-5 h-44 rounded-lg bg-white/[0.04]" />
      </div>
    </div>
  );
}

export function AnalyticsClient({ channels }: { channels: ChannelOption[] }) {
  const [range, setRange] = useState("30");
  const [channelId, setChannelId] = useState("");
  const [data, setData] = useState<AnalyticsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ range });
      if (channelId) params.set("channelId", channelId);
      const res = await fetch(`/api/analytics?${params.toString()}`);
      const json = (await res.json()) as AnalyticsPayload & { error?: string };
      if (!res.ok) throw new Error(json.error ?? `Request failed (${res.status})`);
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load analytics.");
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [range, channelId]);

  useEffect(() => {
    void load();
  }, [load]);

  const totals = data?.totals;
  const isEmpty =
    Boolean(totals) &&
    totals!.commentsSynced === 0 &&
    totals!.aiReplies === 0 &&
    (data?.daily ?? []).every((d) => d.total === 0);

  const rangeLabel = RANGES.find((r) => r.value === range)?.label ?? "30 days";
  const sums = (data?.daily ?? []).reduce(
    (acc, d) => ({
      detected: acc.detected + d.detected,
      generated: acc.generated + d.generated,
      published: acc.published + d.published,
    }),
    { detected: 0, generated: 0, published: 0 }
  );

  return (
    <div className="space-y-5">
      {/* Controls — scope everything below (chart + tables). */}
      <div className="flex flex-wrap items-center gap-3">
        <Segmented
          value={range}
          onChange={(v) => setRange(v)}
          options={RANGES}
        />
        <select
          aria-label="Filter by channel"
          value={channelId}
          onChange={(e) => setChannelId(e.target.value)}
          className="h-8 min-w-[190px] rounded-lg border border-white/10 bg-black/30 px-2.5 text-[13px] text-zinc-200 outline-none transition-colors focus:border-accent-500/50"
        >
          <option value="">All channels</option>
          {channels.map((ch) => (
            <option key={ch.id} value={ch.id}>
              {ch.title}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/10 px-3 text-[13px] text-zinc-300 transition-colors hover:bg-white/[0.04] disabled:opacity-50"
        >
          <RefreshCw className={loading ? "size-3.5 animate-spin" : "size-3.5"} />
          Refresh
        </button>
        {data && (
          <span className="text-[12px] text-zinc-600">
            Scope: {rangeLabel}
            {channelId ? ` · ${channels.find((c) => c.id === channelId)?.title ?? "channel"}` : " · all channels"}
          </span>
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

      {loading && !error && <Skeleton />}

      {!loading && !error && data && isEmpty && (
        <EmptyState
          icon={<Inbox className="size-5" />}
          title="No records in this scope yet"
          description="Analytics appear as soon as real comments, replies or activity events exist for the selected range and channel. Nothing here is simulated."
        />
      )}

      {!loading && !error && data && !isEmpty && (
        <>
          {data.truncated && (
            <div className="flex items-center gap-2 rounded-lg border border-amber-500/25 bg-amber-500/[0.07] px-3.5 py-2.5">
              <AlertTriangle className="size-4 shrink-0 text-amber-400" />
              <p className="text-[12.5px] text-amber-200">
                Large dataset: the breakdowns below cover the most recent records only (row
                cap reached) — headline totals remain exact counts.
              </p>
            </div>
          )}

          {/* Headline totals — exact current-state counts, all-time. */}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <StatCard label="Comments synced" value={totals!.commentsSynced.toLocaleString()} sub="All-time · real records" icon={<Inbox className="size-4" />} />
            <StatCard label="AI replies generated" value={totals!.aiReplies.toLocaleString()} sub="All-time · AI provider replies" icon={<BarChart3 className="size-4" />} />
            <StatCard label="Replies published" value={totals!.published.toLocaleString()} sub="All-time · sent to YouTube" accent icon={<BarChart3 className="size-4" />} />
            <StatCard label="Pending approvals" value={totals!.pending.toLocaleString()} sub="Drafts awaiting your review" icon={<BarChart3 className="size-4" />} />
            <StatCard label="Skipped comments" value={totals!.skipped.toLocaleString()} sub="All-time · ignored by rules" icon={<BarChart3 className="size-4" />} />
            <StatCard label="Failed publishes" value={totals!.failedPublishes.toLocaleString()} sub="All-time · failed attempts" icon={<AlertTriangle className="size-4" />} />
          </div>

          {/* Daily activity chart — bucketed from real activity_logs events. */}
          <SectionCard
            title="Daily activity"
            description={`Activity events per day (${rangeLabel.toLowerCase()} scope). Sums in scope — detected ${sums.detected} · generated ${sums.generated} · published ${sums.published}.`}
          >
            {data.daily.length > 0 && data.daily.some((d) => d.total > 0) ? (
              <BarChart data={data.daily.map((d) => ({ label: d.label, value: d.total }))} />
            ) : (
              <p className="py-8 text-center text-sm text-zinc-500">
                No activity events recorded in this range yet.
              </p>
            )}
          </SectionCard>

          {/* Channel-wise activity — real comment rows + publish events. */}
          <SectionCard
            title="Channel activity"
            description="Comments, replies, skips and published replies per connected channel (in scope)."
          >
            {data.channels.length === 0 ? (
              <p className="py-6 text-center text-sm text-zinc-500">
                No comment records for this scope yet.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="analytics-responsive-table w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-white/[0.07] text-[11px] uppercase tracking-[0.14em] text-zinc-600">
                      <th className="py-2.5 pr-4 font-medium">Channel</th>
                      <th className="py-2.5 pr-4 text-right font-medium">Comments</th>
                      <th className="py-2.5 pr-4 text-right font-medium">Replied</th>
                      <th className="py-2.5 pr-4 text-right font-medium">Skipped</th>
                      <th className="py-2.5 text-right font-medium">Published</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.channels.map((row) => (
                      <tr key={row.channelId} className="border-b border-white/[0.04] last:border-0">
                        <td data-label="Channel" className="py-3 pr-4 font-medium text-zinc-200">{row.title}</td>
                        <td data-label="Comments" className="py-3 pr-4 text-right tabular-nums text-zinc-300">{row.comments}</td>
                        <td data-label="Replied" className="py-3 pr-4 text-right tabular-nums text-zinc-300">{row.replied}</td>
                        <td data-label="Skipped" className="py-3 pr-4 text-right tabular-nums text-zinc-500">{row.skipped}</td>
                        <td data-label="Published" className="py-3 text-right tabular-nums text-accent-400">{row.published}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>

          {/* Most active videos — real comment rows, top 10. */}
          <SectionCard
            title="Most active videos"
            description="Videos with the most comments in the selected scope (top 10)."
          >
            {data.videos.length === 0 ? (
              <p className="py-6 text-center text-sm text-zinc-500">
                No video records for this scope yet.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="analytics-responsive-table w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-white/[0.07] text-[11px] uppercase tracking-[0.14em] text-zinc-600">
                      <th className="py-2.5 pr-4 font-medium">Video</th>
                      <th className="py-2.5 pr-4 text-right font-medium">Comments</th>
                      <th className="py-2.5 text-right font-medium">Replied</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.videos.map((row) => (
                      <tr key={row.videoId} className="border-b border-white/[0.04] last:border-0">
                        <td data-label="Video" className="max-w-[420px] truncate py-3 pr-4 font-medium text-zinc-200" title={row.title}>
                          {row.title}
                        </td>
                        <td data-label="Comments" className="py-3 pr-4 text-right tabular-nums text-zinc-300">{row.comments}</td>
                        <td data-label="Replied" className="py-3 text-right tabular-nums text-accent-400">{row.replied}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>
        </>
      )}
    </div>
  );
}
