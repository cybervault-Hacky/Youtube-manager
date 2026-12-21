import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, Bot, KeyRound, MessagesSquare, Sparkles, Zap } from "lucide-react";
import { Youtube } from "@/components/brand/icons";
import { AreaChart, Donut } from "@/components/charts/charts";
import { Avatar, Badge } from "@/components/ui/badge";
import { PageHeader, SectionCard, StatCard } from "@/components/dashboard/page-header";
import { EmptyState, Skeleton } from "@/components/ui/feedback";
import { getAuthUser } from "@/lib/auth/session";
import {
  getAutomation,
  listActivity,
  listAiKeys,
  listChannels,
  listComments,
} from "@/lib/db/queries";
import { formatNumber, timeAgo } from "@/lib/utils";

export const dynamic = "force-dynamic";

function activitySeries(events: { createdAt: string }[]): Array<{ label: string; value: number }> {
  const days: Array<{ label: string; value: number }> = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - i);
    const next = new Date(d);
    next.setDate(next.getDate() + 1);
    const value = events.filter((e) => {
      const t = new Date(e.createdAt).getTime();
      return t >= d.getTime() && t < next.getTime();
    }).length;
    days.push({
      label: d.toLocaleDateString("en-US", { month: "short", day: "numeric" }),
      value,
    });
  }
  return days;
}

export default async function OverviewPage() {
  const user = await getAuthUser();
  if (!user) redirect("/login");

  const channels = await listChannels(user.id);
  const comments = await listComments(user.id);
  const activity = await listActivity(user.id, 300);
  const automation = await getAutomation(user.id);
  const keys = await listAiKeys(user.id);

  const repliesSent = comments.filter((c) => c.reply).length;
  const draftsGenerated = activity.filter((a) => a.type === "reply.generate").length;
  const openComments = comments.filter((c) => c.status === "new").length;

  const series = activitySeries(activity);
  const previewOnly = comments.length > 0 && comments.every((c) => c.preview);

  const sentimentCounts = {
    positive: comments.filter((c) => c.sentiment === "positive").length,
    neutral: comments.filter((c) => c.sentiment === "neutral").length,
    negative: comments.filter((c) => c.sentiment === "negative").length,
    question: comments.filter((c) => c.sentiment === "question").length,
  };
  const hasComments = comments.length > 0;

  const recentActivity = activity.slice(0, 6);
  const recentComments = comments.slice(0, 4);

  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

  return (
    <div className="anim-fade-in">
      <PageHeader
        title={`${greeting}, ${user.name.split(" ")[0]}`}
        description={
          channels.length === 0
            ? "Connect your first YouTube channel to start managing comments."
            : "Here's what's happening in your comment workspace today."
        }
        actions={
          <>
            <Link href="/dashboard/channels" className="btn btn-secondary h-9 px-4 text-sm">
              <Youtube size={15} />
              Connect channel
            </Link>
            <Link href="/dashboard/comments" className="btn btn-primary h-9 px-4 text-sm">
              <MessagesSquare size={15} />
              Open inbox
            </Link>
          </>
        }
      />

      {/* Stat cards */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Channels"
          value={formatNumber(channels.length)}
          sub={
            channels.length === 0 ? (
              <span className="text-accent-400">Connect one to go live →</span>
            ) : (
              `${channels.filter((c) => c.status === "connected").length} synced via OAuth`
            )
          }
          icon={<Youtube size={16} />}
        />
        <StatCard
          label="Replies sent"
          value={formatNumber(repliesSent)}
          sub={`${formatNumber(draftsGenerated)} AI drafts generated all-time`}
          icon={<Bot size={16} />}
        />
        <StatCard
          label="Awaiting reply"
          value={formatNumber(openComments)}
          sub={
            openComments > 0 ? (
              <span className="text-warn-400">Needs your attention</span>
            ) : (
              "Inbox zero ✨"
            )
          }
          icon={<MessagesSquare size={16} />}
        />
        <StatCard
          label="Automation"
          value={automation.autoReply ? "Auto-reply on" : "Review mode"}
          sub={`Cap ${automation.maxRepliesPerDay}/day · ${
            automation.quietHoursEnabled
              ? `quiet ${automation.quietStart}–${automation.quietEnd}`
              : "no quiet hours"
          }`}
          icon={<Zap size={16} />}
          accent={automation.autoReply}
        />
      </div>

      {/* Charts + setup checklist */}
      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <SectionCard
          className="xl:col-span-2"
          title="Workspace activity"
          description="Actions recorded in your workspace over the last 14 days"
          actions={<Badge tone="green" dot>Live</Badge>}
        >
          <AreaChart data={series} height={220} format="actions" />
        </SectionCard>

        <SectionCard
          title="Comment sentiment"
          description={
            hasComments
              ? previewOnly
                ? channels.length > 0
                  ? "Sample distribution — run a sync to pull real comments"
                  : "Sample distribution — connect a channel for live data"
                : "Distribution across your managed comments"
              : "No comments yet"
          }
        >
          {hasComments ? (
            <Donut
              size={150}
              centerValue={`${comments.length}`}
              centerLabel="comments"
              segments={[
                { label: "Positive", value: sentimentCounts.positive, color: "#34d399" },
                { label: "Question", value: sentimentCounts.question, color: "#60a5fa" },
                { label: "Neutral", value: sentimentCounts.neutral, color: "#a1a1aa" },
                { label: "Negative", value: sentimentCounts.negative, color: "#ff3b4e" },
              ]}
            />
          ) : (
            <EmptyState
              icon={<MessagesSquare size={20} />}
              title="Nothing to analyze yet"
              description="Comments will appear here once a channel is connected."
              className="border-0 bg-transparent py-8"
            />
          )}
        </SectionCard>
      </div>

      {/* Setup checklist + recent activity */}
      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <SectionCard
          title="Get the most out of your workspace"
          description="Three steps to full AI comment management"
        >
          <ol className="space-y-3">
            {[
              {
                done: channels.length > 0,
                href: "/dashboard/channels",
                icon: <Youtube size={15} />,
                title: "Connect a YouTube channel",
                body: "Official Google OAuth — revoke anytime.",
              },
              {
                done: keys.length > 0,
                href: "/dashboard/api-settings",
                icon: <KeyRound size={15} />,
                title: "Add your AI API key",
                body: "OpenAI, Anthropic or Gemini — encrypted at rest.",
              },
              {
                done: false,
                href: "/dashboard/personality",
                icon: <Sparkles size={15} />,
                title: "Tune your AI personality",
                body: "Warmth, humor, formality and custom instructions.",
              },
            ].map((step, i) => (
              <li key={step.title}>
                <Link
                  href={step.href}
                  className="group flex items-start gap-3.5 rounded-xl border border-white/8 bg-white/[0.02] p-3.5 transition hover:border-white/15 hover:bg-white/[0.04]"
                >
                  <span
                    className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[11px] font-semibold ${
                      step.done
                        ? "bg-ok-400/15 text-ok-400"
                        : "bg-accent-500/12 text-accent-400"
                    }`}
                  >
                    {step.done ? "✓" : i + 1}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2 text-[13.5px] font-medium text-zinc-200">
                      {step.title}
                      <ArrowRight
                        size={13}
                        className="text-zinc-600 transition-transform group-hover:translate-x-0.5 group-hover:text-accent-400"
                      />
                    </span>
                    <span className="mt-0.5 block text-[12.5px] leading-snug text-zinc-500">
                      {step.body}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        </SectionCard>

        <SectionCard
          title="Recent activity"
          description="Everything that happened in your workspace"
          actions={
            <Link
              href="/dashboard/activity"
              className="text-[12.5px] font-medium text-accent-400 hover:text-accent-300"
            >
              View all
            </Link>
          }
        >
          {recentActivity.length > 0 ? (
            <ul className="space-y-3">
              {recentActivity.map((ev) => (
                <li key={ev.id} className="flex items-start gap-3">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent-500/70" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] text-zinc-300">{ev.title}</p>
                    {ev.detail && (
                      <p className="truncate text-[12px] text-zinc-600">{ev.detail}</p>
                    )}
                  </div>
                  <span className="shrink-0 font-mono text-[10.5px] text-zinc-600">
                    {timeAgo(ev.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-6 text-center text-[13px] text-zinc-600">
              No activity recorded yet.
            </p>
          )}
        </SectionCard>

        <SectionCard
          title="Latest comments"
          description={
            previewOnly
              ? channels.length > 0
                ? "Sample comments — run a sync to pull real ones from YouTube"
                : "Sample comments — connect a channel for live sync"
              : "Newest comments in your inbox"
          }
          actions={
            <Link
              href="/dashboard/comments"
              className="text-[12.5px] font-medium text-accent-400 hover:text-accent-300"
            >
              Open inbox
            </Link>
          }
        >
          {recentComments.length > 0 ? (
            <ul className="space-y-3">
              {recentComments.map((c) => (
                <li key={c.id} className="flex items-start gap-3">
                  <Avatar name={c.author} hue={c.avatarHue} size={28} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium text-zinc-300">
                      {c.author}
                      {c.reply && (
                        <Badge tone="green" className="ml-2 align-middle">
                          replied
                        </Badge>
                      )}
                    </p>
                    <p className="line-clamp-1 text-[12.5px] text-zinc-600">{c.text}</p>
                  </div>
                  <span className="shrink-0 font-mono text-[10.5px] text-zinc-600">
                    {timeAgo(c.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <div className="py-4">
              <EmptyState
                icon={<MessagesSquare size={20} />}
                title="Your inbox is empty"
                description="Connect a channel to start receiving comments."
                className="border-0 bg-transparent py-6"
              />
            </div>
          )}
        </SectionCard>
      </div>
    </div>
  );
}
