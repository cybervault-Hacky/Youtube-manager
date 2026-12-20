import { redirect } from "next/navigation";
import { AlertTriangle, Bot, CheckCircle2, Gauge, MessageSquare, Send, Zap } from "lucide-react";
import { AreaChart, BarChart, Donut } from "@/components/charts/charts";
import { Badge } from "@/components/ui/badge";
import { PageHeader, SectionCard, StatCard } from "@/components/dashboard/page-header";
import { getAuthUser } from "@/lib/auth/session";
import {
  getAutomation,
  listActivity,
  listAiKeys,
  listChannels,
  listComments,
} from "@/lib/db/queries";
import { SAMPLE_ENGAGEMENT } from "@/lib/preview";
import { formatNumber } from "@/lib/utils";

export const dynamic = "force-dynamic";

function last14(events: { createdAt: string }[]): Array<{ label: string; value: number }> {
  const out: Array<{ label: string; value: number }> = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - i);
    const next = new Date(d);
    next.setDate(next.getDate() + 1);
    out.push({
      label: d.toLocaleDateString("en-US", { month: "short", day: "numeric" }),
      value: events.filter((e) => {
        const t = new Date(e.createdAt).getTime();
        return t >= d.getTime() && t < next.getTime();
      }).length,
    });
  }
  return out;
}

export default async function AnalyticsPage() {
  const user = await getAuthUser();
  if (!user) redirect("/login");

  const comments = await listComments(user.id);
  const activity = await listActivity(user.id, 500);
  const channels = await listChannels(user.id);
  const automation = await getAutomation(user.id);
  const keys = await listAiKeys(user.id);

  const repliesSent = comments.filter((c) => c.reply).length;
  const drafts = activity.filter((a) => a.type === "reply.generate").length;
  const open = comments.filter((c) => c.status === "new").length;
  const resolved = comments.filter((c) => c.status === "resolved").length;

  const activitySeries = last14(activity);
  const busiestDay = activitySeries.reduce(
    (best, d) => (d.value > best.value ? d : best),
    activitySeries[0]
  );

  const sentiment = {
    positive: comments.filter((c) => c.sentiment === "positive").length,
    neutral: comments.filter((c) => c.sentiment === "neutral").length,
    negative: comments.filter((c) => c.sentiment === "negative").length,
    question: comments.filter((c) => c.sentiment === "question").length,
  };

  const sampleViews = SAMPLE_ENGAGEMENT.views.map((v, i) => ({
    label: SAMPLE_ENGAGEMENT.labels[i],
    value: v,
  }));
  const sampleComments = SAMPLE_ENGAGEMENT.comments.map((v, i) => ({
    label: SAMPLE_ENGAGEMENT.labels[i],
    value: v,
  }));

  const replyRate = comments.length > 0 ? Math.round((repliesSent / comments.length) * 100) : 0;

  return (
    <div className="anim-fade-in space-y-4">
      <PageHeader
        title="Analytics"
        description="Your live workspace metrics alongside clearly-labelled engagement previews until channels are fully synced."
        actions={<Badge tone="blue" dot>{channels.length} channel(s)</Badge>}
      />

      {/* Live KPIs */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Comments managed"
          value={formatNumber(comments.length)}
          sub={`${open} awaiting reply`}
          icon={<MessageSquare size={16} />}
        />
        <StatCard
          label="Replies sent"
          value={formatNumber(repliesSent)}
          sub={`${replyRate}% reply rate`}
          icon={<Send size={16} />}
          accent
        />
        <StatCard
          label="AI drafts generated"
          value={formatNumber(drafts)}
          sub={keys.length > 0 ? "Using your connected key(s)" : "Add a key to generate"}
          icon={<Bot size={16} />}
        />
        <StatCard
          label="Resolved"
          value={formatNumber(resolved)}
          sub={`Automation: ${automation.autoReply ? "auto-reply on" : "review mode"}`}
          icon={<CheckCircle2 size={16} />}
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <SectionCard
          className="xl:col-span-2"
          title="Workspace activity"
          description={`Actions per day · busiest day ${busiestDay?.label ?? "—"} (${busiestDay?.value ?? 0})`}
          actions={<Badge tone="green" dot>Live data</Badge>}
        >
          <BarChart data={activitySeries} height={190} format="actions" />
        </SectionCard>

        <SectionCard
          title="Comment sentiment"
          description={
            comments.length > 0
              ? comments.every((c) => c.preview)
                ? "Sample comments"
                : "Live comments"
              : "No comments yet"
          }
          actions={<Badge tone={comments.length > 0 ? "green" : "neutral"}>
            {comments.length > 0 ? "Live" : "Empty"}
          </Badge>}
        >
          {comments.length > 0 ? (
            <Donut
              size={150}
              centerValue={`${Math.round((sentiment.positive / comments.length) * 100)}%`}
              centerLabel="positive"
              segments={[
                { label: "Positive", value: sentiment.positive, color: "#34d399" },
                { label: "Question", value: sentiment.question, color: "#60a5fa" },
                { label: "Neutral", value: sentiment.neutral, color: "#a1a1aa" },
                { label: "Negative", value: sentiment.negative, color: "#ff3b4e" },
              ]}
            />
          ) : (
            <p className="py-10 text-center text-[13px] text-zinc-600">
              Connect a channel to see sentiment.
            </p>
          )}
        </SectionCard>
      </div>

      {/* Sample engagement previews */}
      <div className="flex items-start gap-3 rounded-xl border border-warn-400/25 bg-warn-400/8 px-4 py-3.5 text-[13.5px] text-warn-400">
        <AlertTriangle size={17} className="mt-0.5 shrink-0" />
        <span>
          <strong className="font-semibold">Preview metrics below are sample data.</strong> Views
          and comment trends come from a labelled demo series — live channel metrics appear
          once Google OAuth is configured and a channel is connected.
        </span>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <SectionCard
          title="Channel views"
          description="Sample 14-day view trend"
          actions={<Badge tone="purple">sample</Badge>}
        >
          <AreaChart data={sampleViews} height={210} format="views" accent="#60a5fa" />
        </SectionCard>
        <SectionCard
          title="Comments per day"
          description="Sample 14-day comment volume"
          actions={<Badge tone="purple">sample</Badge>}
        >
          <AreaChart data={sampleComments} height={210} format="comments" />
        </SectionCard>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <SectionCard title="Reply rate" description="Replies ÷ managed comments">
          <div className="flex items-center gap-4">
            <div className="relative h-16 w-16 shrink-0">
              <svg viewBox="0 0 36 36" className="-rotate-90">
                <circle
                  cx="18"
                  cy="18"
                  r="15.5"
                  fill="none"
                  stroke="rgba(255,255,255,0.06)"
                  strokeWidth="4"
                />
                <circle
                  cx="18"
                  cy="18"
                  r="15.5"
                  fill="none"
                  stroke="#ff3b4e"
                  strokeWidth="4"
                  strokeDasharray={`${(replyRate / 100) * 97.4} 97.4`}
                  strokeLinecap="round"
                />
              </svg>
              <span className="absolute inset-0 flex items-center justify-center text-[13px] font-semibold text-white">
                {replyRate}%
              </span>
            </div>
            <p className="text-[13px] leading-relaxed text-zinc-500">
              {repliesSent} of {comments.length} comments have a reply from you or your AI.
            </p>
          </div>
        </SectionCard>

        <SectionCard title="Throughput" description="Last 14 days">
          <div className="space-y-3 text-[13.5px]">
            <p className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-zinc-500">
                <Zap size={14} className="text-accent-400" /> Actions recorded
              </span>
              <span className="font-semibold text-zinc-200">
                {activitySeries.reduce((s, d) => s + d.value, 0)}
              </span>
            </p>
            <p className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-zinc-500">
                <Gauge size={14} className="text-info-400" /> Daily cap
              </span>
              <span className="font-semibold text-zinc-200">{automation.maxRepliesPerDay}</span>
            </p>
            <p className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-zinc-500">
                <Bot size={14} className="text-ok-400" /> Drafts generated
              </span>
              <span className="font-semibold text-zinc-200">{drafts}</span>
            </p>
          </div>
        </SectionCard>

        <SectionCard title="Status breakdown" description="Where comments stand">
          <div className="space-y-2.5">
            {[
              { label: "New", value: open, color: "#fbbf24" },
              { label: "Replied", value: repliesSent, color: "#34d399" },
              { label: "Resolved", value: resolved, color: "#a1a1aa" },
            ].map((row) => {
              const pct = comments.length ? Math.round((row.value / comments.length) * 100) : 0;
              return (
                <div key={row.label}>
                  <div className="mb-1 flex justify-between text-[12.5px]">
                    <span className="text-zinc-500">{row.label}</span>
                    <span className="tabular-nums text-zinc-300">
                      {row.value} · {pct}%
                    </span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-white/6">
                    <div
                      className="h-full rounded-full transition-all duration-700"
                      style={{ width: `${pct}%`, background: row.color }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </SectionCard>
      </div>
    </div>
  );
}
