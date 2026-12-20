"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { AlertTriangle, Bell, BellOff, CheckCheck, CheckCircle2, Info, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import { Segmented } from "@/components/ui/interactive";
import { useToast } from "@/components/ui/toast";
import { cn, formatDateTime, timeAgo } from "@/lib/utils";
import type { AppNotification } from "@/lib/store/types";

const TYPE_ICON: Record<AppNotification["type"], React.ReactNode> = {
  welcome: <Sparkles size={15} />,
  success: <CheckCircle2 size={15} />,
  warning: <AlertTriangle size={15} />,
  info: <Info size={15} />,
};

const TYPE_TONE: Record<AppNotification["type"], string> = {
  welcome: "text-purple-300 bg-violet-400/10",
  success: "text-ok-400 bg-ok-400/10",
  warning: "text-warn-400 bg-warn-400/10",
  info: "text-info-400 bg-info-400/10",
};

export function NotificationsClient({
  notifications,
}: {
  notifications: AppNotification[];
}) {
  const router = useRouter();
  const toast = useToast();
  const [scope, setScope] = useState<"all" | "unread">("all");
  const [busy, setBusy] = useState(false);

  const unread = notifications.filter((n) => !n.read).length;
  const visible = scope === "unread" ? notifications.filter((n) => !n.read) : notifications;

  async function markAll() {
    setBusy(true);
    try {
      const res = await fetch("/api/notifications", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        toast.error(data.error ?? "Could not mark notifications as read.");
        return;
      }
      toast.success("All notifications marked as read.");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function markOne(n: AppNotification) {
    if (!n.read) {
      try {
        await fetch("/api/notifications", {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ ids: [n.id] }),
        });
      } catch {
        /* non-fatal */
      }
    }
    if (n.href) {
      router.push(n.href);
      router.refresh();
    } else {
      router.refresh();
    }
  }

  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex items-center gap-3">
          <Segmented<"all" | "unread">
            value={scope}
            onChange={setScope}
            options={[
              { value: "all", label: `All ${notifications.length}` },
              { value: "unread", label: `Unread ${unread}` },
            ]}
          />
          {unread > 0 && <Badge tone="red" dot>{unread} new</Badge>}
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={markAll}
          loading={busy}
          disabled={unread === 0}
        >
          {!busy && <CheckCheck size={14} />}
          Mark all as read
        </Button>
      </div>

      {visible.length > 0 ? (
        <div className="card divide-y divide-white/[0.05] overflow-hidden">
          {visible.map((n) => (
            <button
              key={n.id}
              type="button"
              onClick={() => markOne(n)}
              className={cn(
                "flex w-full items-start gap-3.5 px-4 py-4 text-left transition-colors hover:bg-white/[0.025] sm:px-5",
                !n.read && "bg-accent-500/[0.04]"
              )}
            >
              <span
                className={cn(
                  "mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg",
                  TYPE_TONE[n.type]
                )}
              >
                {TYPE_ICON[n.type]}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span
                    className={cn(
                      "text-[13.5px] font-medium",
                      n.read ? "text-zinc-400" : "text-zinc-100"
                    )}
                  >
                    {n.title}
                  </span>
                  {!n.read && <span className="h-1.5 w-1.5 rounded-full bg-accent-500" />}
                  {n.href && (
                    <span className="font-mono text-[10.5px] uppercase tracking-wider text-zinc-600">
                      opens {n.href.replace("/dashboard", "")}
                    </span>
                  )}
                </span>
                <span className="mt-0.5 block text-[13px] leading-relaxed text-zinc-500">
                  {n.body}
                </span>
              </span>
              <time
                dateTime={n.createdAt}
                title={formatDateTime(n.createdAt)}
                className="shrink-0 font-mono text-[11px] text-zinc-600"
              >
                {timeAgo(n.createdAt)}
              </time>
            </button>
          ))}
        </div>
      ) : (
        <EmptyState
          icon={scope === "unread" ? <BellOff size={22} /> : <Bell size={22} />}
          title={scope === "unread" ? "You're all caught up" : "No notifications yet"}
          description={
            scope === "unread"
              ? "Every notification has been read."
              : "Workspace events will show up here as they happen."
          }
          action={
            scope === "unread" ? (
              <Button size="sm" variant="secondary" onClick={() => setScope("all")}>
                Show all
              </Button>
            ) : undefined
          }
        />
      )}
    </div>
  );
}
