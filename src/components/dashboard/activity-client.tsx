"use client";

import { useMemo, useState } from "react";
import {
  Activity,
  Bot,
  KeyRound,
  LogIn,
  MessageSquare,
  Search,
  Settings,
  Sparkles,
  UserCog,
  Zap,
} from "lucide-react";
import { Youtube } from "@/components/brand/icons";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/field";
import { EmptyState } from "@/components/ui/feedback";
import { Segmented } from "@/components/ui/interactive";
import { cn, formatDateTime, timeAgo } from "@/lib/utils";
import type { ActivityEvent } from "@/lib/store/types";

type Filter = "all" | "account" | "channel" | "reply" | "settings" | "security";

const CATEGORY_META: Record<
  string,
  { icon: React.ReactNode; tone: string; group: Filter }
> = {
  "account.register": { icon: <UserCog size={14} />, tone: "text-info-400 bg-info-400/10", group: "account" },
  "account.login": { icon: <LogIn size={14} />, tone: "text-ok-400 bg-ok-400/10", group: "account" },
  "account.update": { icon: <UserCog size={14} />, tone: "text-info-400 bg-info-400/10", group: "account" },
  "account.delete": { icon: <UserCog size={14} />, tone: "text-accent-400 bg-accent-500/10", group: "account" },
  "channel.connect": { icon: <Youtube size={14} />, tone: "text-accent-400 bg-accent-500/10", group: "channel" },
  "channel.add": { icon: <Youtube size={14} />, tone: "text-accent-400 bg-accent-500/10", group: "channel" },
  "channel.remove": { icon: <Youtube size={14} />, tone: "text-zinc-400 bg-white/6", group: "channel" },
  "oauth.connect": { icon: <Youtube size={14} />, tone: "text-accent-400 bg-accent-500/10", group: "channel" },
  "ai_key.add": { icon: <KeyRound size={14} />, tone: "text-ok-400 bg-ok-400/10", group: "security" },
  "ai_key.remove": { icon: <KeyRound size={14} />, tone: "text-zinc-400 bg-white/6", group: "security" },
  "personality.update": { icon: <Sparkles size={14} />, tone: "text-purple-300 bg-violet-400/10", group: "settings" },
  "automation.update": { icon: <Zap size={14} />, tone: "text-warn-400 bg-warn-400/10", group: "settings" },
  "reply.generate": { icon: <Bot size={14} />, tone: "text-accent-400 bg-accent-500/10", group: "reply" },
  "comment.resolve": { icon: <MessageSquare size={14} />, tone: "text-ok-400 bg-ok-400/10", group: "reply" },
};

function metaFor(type: string) {
  return CATEGORY_META[type] ?? {
    icon: <Activity size={14} />,
    tone: "text-zinc-400 bg-white/6",
    group: "settings" as Filter,
  };
}

const FILTERS: Array<{ value: Filter; label: string }> = [
  { value: "all", label: "All" },
  { value: "reply", label: "AI & replies" },
  { value: "channel", label: "Channels" },
  { value: "account", label: "Account" },
  { value: "settings", label: "Settings" },
  { value: "security", label: "Keys" },
];

export function ActivityClient({ events }: { events: ActivityEvent[] }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return events.filter((e) => {
      if (filter !== "all" && metaFor(e.type).group !== filter) return false;
      if (q && !e.title.toLowerCase().includes(q) && !(e.detail ?? "").toLowerCase().includes(q))
        return false;
      return true;
    });
  }, [events, filter, query]);

  const byDay = new Map<string, ActivityEvent[]>();
  for (const ev of filtered) {
    const day = new Date(ev.createdAt).toLocaleDateString("en-US", {
      weekday: "long",
      month: "long",
      day: "numeric",
      year: "numeric",
    });
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day)!.push(ev);
  }

  return (
    <div className="space-y-4">
      <div className="card flex flex-col gap-3.5 p-4 lg:flex-row lg:items-center lg:justify-between">
        <Segmented<Filter>
          value={filter}
          onChange={setFilter}
          options={FILTERS}
        />
        <div className="relative lg:w-72">
          <Search
            size={15}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-zinc-600"
          />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search activity…"
            className="h-9 pl-9 text-[13px]"
            aria-label="Search activity"
          />
        </div>
      </div>

      {filtered.length > 0 ? (
        <div className="space-y-6">
          {[...byDay.entries()].map(([day, dayEvents]) => (
            <div key={day}>
              <h3 className="mb-3 font-mono text-[11px] uppercase tracking-[0.18em] text-zinc-600">
                {day}
              </h3>
              <div className="card divide-y divide-white/[0.05] overflow-hidden">
                {dayEvents.map((ev) => {
                  const meta = metaFor(ev.type);
                  return (
                    <div
                      key={ev.id}
                      className="flex items-start gap-3.5 px-4 py-3.5 transition-colors hover:bg-white/[0.02] sm:px-5"
                    >
                      <span
                        className={cn(
                          "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg",
                          meta.tone
                        )}
                      >
                        {meta.icon}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                          <p className="text-[13.5px] font-medium text-zinc-200">{ev.title}</p>
                          <Badge tone="neutral" className="font-mono text-[10px]">
                            {ev.type}
                          </Badge>
                        </div>
                        {ev.detail && (
                          <p className="mt-0.5 truncate text-[12.5px] text-zinc-600">{ev.detail}</p>
                        )}
                      </div>
                      <time
                        dateTime={ev.createdAt}
                        title={formatDateTime(ev.createdAt)}
                        className="shrink-0 font-mono text-[11px] text-zinc-600"
                      >
                        {timeAgo(ev.createdAt)}
                      </time>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <EmptyState
          icon={<Activity size={22} />}
          title={events.length === 0 ? "No activity yet" : "Nothing matches your filters"}
          description={
            events.length === 0
              ? "Actions like sign-ins, replies and settings changes will appear here."
              : "Try a different filter or clear your search."
          }
        />
      )}
    </div>
  );
}
