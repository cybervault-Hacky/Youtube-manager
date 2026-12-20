"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Bot,
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  MessageSquare,
  RefreshCcw,
  Search,
  Send,
  Sparkles,
} from "lucide-react";
import { Youtube } from "@/components/brand/icons";
import { Avatar, Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { EmptyState } from "@/components/ui/feedback";
import { Segmented } from "@/components/ui/interactive";
import { useToast } from "@/components/ui/toast";
import { cn, timeAgo } from "@/lib/utils";
import type { Channel, CommentRecord } from "@/lib/store/types";

type StatusFilter = "all" | "new" | "replied" | "resolved";

const SENTIMENT_TONE = {
  positive: "green",
  neutral: "neutral",
  negative: "red",
  question: "blue",
} as const;

const STATUS_LABEL: Record<CommentRecord["status"], string> = {
  new: "New",
  replied: "Replied",
  resolved: "Resolved",
};

export function CommentsClient({
  comments,
  channels,
  hasKeys,
}: {
  comments: CommentRecord[];
  channels: Channel[];
  hasKeys: boolean;
}) {
  const router = useRouter();
  const toast = useToast();

  const [status, setStatus] = useState<StatusFilter>("all");
  const [query, setQuery] = useState("");
  const [channelId, setChannelId] = useState("");
  const [composerId, setComposerId] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  const previewOnly = comments.length > 0 && comments.every((c) => c.preview);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return comments.filter((c) => {
      if (status !== "all" && c.status !== status) return false;
      if (channelId && c.channelId !== channelId) return false;
      if (
        q &&
        !c.text.toLowerCase().includes(q) &&
        !c.author.toLowerCase().includes(q) &&
        !c.videoTitle.toLowerCase().includes(q)
      )
        return false;
      return true;
    });
  }, [comments, status, query, channelId]);

  const counts = {
    all: comments.length,
    new: comments.filter((c) => c.status === "new").length,
    replied: comments.filter((c) => c.status === "replied").length,
    resolved: comments.filter((c) => c.status === "resolved").length,
  };

  function openComposer(comment: CommentRecord) {
    setComposerId(comment.id);
    setText(comment.reply?.text ?? "");
    setBanner(null);
  }

  async function generate(comment: CommentRecord) {
    setBusyId(comment.id);
    setBanner(null);
    try {
      const res = await fetch(`/api/comments/${comment.id}/reply`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "generate" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 400 && data.fields?.key) {
          setBanner(data.fields.key);
        } else {
          toast.error(data.error ?? "Could not generate a draft.");
        }
        return;
      }
      setComposerId(comment.id);
      setText(data.text);
      toast.success("Draft generated — edit it, then send.");
      router.refresh();
    } catch {
      toast.error("Network error — please try again.");
    } finally {
      setBusyId(null);
    }
  }

  async function send(comment: CommentRecord) {
    if (text.trim().length < 2) {
      toast.error("Write a reply before sending.");
      return;
    }
    setBusyId(comment.id);
    try {
      const res = await fetch(`/api/comments/${comment.id}/reply`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "send", text: text.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error ?? "Could not send the reply.");
        return;
      }
      toast.success(comment.preview ? "Reply saved to sample comment." : "Reply posted to YouTube.");
      setComposerId(null);
      setText("");
      router.refresh();
    } catch {
      toast.error("Network error — please try again.");
    } finally {
      setBusyId(null);
    }
  }

  async function setStatusValue(comment: CommentRecord, next: CommentRecord["status"]) {
    setBusyId(comment.id);
    try {
      const res = await fetch(`/api/comments/${comment.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: next }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        toast.error(data.error ?? "Could not update the comment.");
        return;
      }
      router.refresh();
    } finally {
      setBusyId(null);
    }
  }

  async function copyText(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      toast.success("Copied to clipboard.");
    } catch {
      toast.error("Clipboard access was blocked by the browser.");
    }
  }

  return (
    <div className="space-y-4">
      {/* Notices */}
      {previewOnly && (
        <div className="flex items-start gap-3 rounded-xl border border-warn-400/25 bg-warn-400/8 px-4 py-3.5 text-[13.5px] text-warn-400">
          <AlertTriangle size={17} className="mt-0.5 shrink-0" />
          <span>
            <strong className="font-semibold">Sample data mode.</strong> These are clearly
            labelled preview comments so you can explore the workflow.{" "}
            <Link href="/dashboard/channels" className="underline underline-offset-2">
              Connect a channel
            </Link>{" "}
            to load live comments via the YouTube Data API.
          </span>
        </div>
      )}
      {!hasKeys && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-accent-500/25 bg-accent-500/8 px-4 py-3.5 text-[13.5px] text-accent-300">
          <KeyRound size={17} className="shrink-0" />
          <span className="flex-1">
            Add an AI API key to generate reply drafts with your own OpenAI, Anthropic or
            Gemini account.
          </span>
          <Link href="/dashboard/api-settings" className="btn btn-primary h-8 px-3.5 text-[13px]">
            Add API key
          </Link>
        </div>
      )}
      {banner && (
        <div className="flex items-center gap-3 rounded-xl border border-accent-500/25 bg-accent-500/8 px-4 py-3.5 text-[13.5px] text-accent-300">
          <AlertTriangle size={17} className="shrink-0" />
          <span className="flex-1">{banner}</span>
          <Link href="/dashboard/api-settings" className="btn btn-secondary h-8 px-3.5 text-[13px]">
            Add key
          </Link>
        </div>
      )}

      {/* Toolbar */}
      <div className="card flex flex-col gap-3.5 p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <Segmented<StatusFilter>
            value={status}
            onChange={setStatus}
            options={[
              { value: "all", label: `All ${counts.all}` },
              { value: "new", label: `New ${counts.new}` },
              { value: "replied", label: `Replied ${counts.replied}` },
              { value: "resolved", label: `Resolved ${counts.resolved}` },
            ]}
          />
          {channels.length > 1 && (
            <select
              value={channelId}
              onChange={(e) => setChannelId(e.target.value)}
              className="input h-9 w-auto py-1.5 text-[13px]"
              aria-label="Filter by channel"
            >
              <option value="">All channels</option>
              {channels.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  {ch.title}
                </option>
              ))}
            </select>
          )}
        </div>
        <div className="relative lg:w-72">
          <Search
            size={15}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-zinc-600"
          />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search comments, authors, videos…"
            className="h-9 pl-9 text-[13px]"
            aria-label="Search comments"
          />
        </div>
      </div>

      {/* List */}
      {filtered.length > 0 ? (
        <div className="space-y-3">
          {filtered.map((c) => {
            const channel = channels.find((ch) => ch.id === c.channelId);
            const composing = composerId === c.id;
            const busy = busyId === c.id;
            return (
              <article key={c.id} className="card overflow-hidden">
                <div className="p-4 sm:p-5">
                  <div className="flex items-start gap-3.5">
                    <Avatar name={c.author} hue={c.avatarHue} size={38} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                        <span className="text-[14px] font-semibold text-zinc-100">
                          {c.author}
                        </span>
                        <span className="text-[12.5px] text-zinc-600">{c.authorHandle}</span>
                        <span className="font-mono text-[11px] text-zinc-700">
                          {timeAgo(c.createdAt)}
                        </span>
                        <Badge tone={SENTIMENT_TONE[c.sentiment]}>{c.sentiment}</Badge>
                        <Badge tone={c.status === "new" ? "amber" : c.status === "replied" ? "green" : "neutral"}>
                          {STATUS_LABEL[c.status]}
                        </Badge>
                        {c.preview && (
                          <Badge tone="purple">sample</Badge>
                        )}
                      </div>

                      <p className="mt-2 text-[14px] leading-relaxed text-zinc-300">{c.text}</p>

                      <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-zinc-600">
                        <span className="inline-flex items-center gap-1.5">
                          <Youtube size={12} className="text-zinc-700" />
                          <span className="max-w-[240px] truncate">{c.videoTitle}</span>
                        </span>
                        {channel && (
                          <span className="inline-flex items-center gap-1.5">
                            <MessageSquare size={12} className="text-zinc-700" />
                            {channel.title}
                          </span>
                        )}
                        <span>{c.likes} likes</span>
                      </div>

                      {c.reply && !composing && (
                        <div className="mt-3 rounded-lg border border-ok-400/20 bg-ok-400/[0.05] p-3">
                          <p className="flex items-center gap-2 font-mono text-[10.5px] uppercase tracking-wider text-ok-400">
                            <CheckCircle2 size={11} />
                            Your reply · {timeAgo(c.reply.createdAt)}
                          </p>
                          <p className="mt-1.5 text-[13.5px] leading-relaxed text-zinc-300">
                            {c.reply.text}
                          </p>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="mt-3.5 flex flex-wrap items-center gap-2 pl-[54px]">
                    {!c.reply && (
                      <Button
                        size="sm"
                        variant={c.status === "new" ? "primary" : "secondary"}
                        loading={busy}
                        onClick={() => generate(c)}
                      >
                        {!busy && <Sparkles size={13.5} />}
                        Generate AI draft
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => (composing ? setComposerId(null) : openComposer(c))}
                    >
                      {composing ? "Close" : c.reply ? "Edit & resend" : "Reply"}
                    </Button>
                    {c.status !== "resolved" && (
                      <Button
                        size="sm"
                        variant="ghost"
                        loading={busy}
                        onClick={() => setStatusValue(c, "resolved")}
                      >
                        {!busy && <Check size={13.5} />}
                        Resolve
                      </Button>
                    )}
                    {c.status === "resolved" && (
                      <Button
                        size="sm"
                        variant="ghost"
                        loading={busy}
                        onClick={() => setStatusValue(c, "new")}
                      >
                        {!busy && <RefreshCcw size={13.5} />}
                        Reopen
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => copyText(c.reply?.text ?? c.text)}
                      className="text-zinc-600"
                    >
                      <Copy size={13.5} />
                      Copy
                    </Button>
                  </div>
                </div>

                {/* Composer */}
                {composing && (
                  <div className="anim-fade-in border-t border-white/8 bg-black/30 p-4 sm:p-5">
                    <div className="mb-2 flex items-center justify-between">
                      <p className="flex items-center gap-2 font-mono text-[10.5px] uppercase tracking-wider text-zinc-500">
                        <Bot size={12} className="text-accent-400" />
                        Reply to {c.author}
                      </p>
                      <button
                        type="button"
                        onClick={() => generate(c)}
                        disabled={busy}
                        className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-accent-400 transition hover:text-accent-300 disabled:opacity-50"
                      >
                        <RefreshCcw size={12.5} className={cn(busy && "spin")} />
                        Regenerate draft
                      </button>
                    </div>
                    <textarea
                      value={text}
                      onChange={(e) => setText(e.target.value)}
                      rows={3}
                      placeholder="Write your reply, or generate an AI draft first…"
                      className="input resize-y text-[14px] leading-relaxed"
                    />
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                      <p className="text-[11.5px] text-zinc-600">
                        {c.preview
                          ? "Saved locally to this sample comment."
                          : "Posts to YouTube via the Data API."}
                      </p>
                      <div className="flex gap-2.5">
                        <Button size="sm" variant="ghost" onClick={() => setComposerId(null)}>
                          Cancel
                        </Button>
                        <Button
                          size="sm"
                          loading={busy}
                          onClick={() => send(c)}
                          disabled={text.trim().length < 2}
                        >
                          {!busy && <Send size={13.5} />}
                          Send reply
                        </Button>
                      </div>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      ) : (
        <EmptyState
          icon={<MessageSquare size={22} />}
          title={comments.length === 0 ? "No comments yet" : "No comments match your filters"}
          description={
            comments.length === 0
              ? "Connect a channel to start receiving comments in this inbox."
              : "Try a different status filter or clear your search."
          }
          action={
            comments.length === 0 ? (
              <Link href="/dashboard/channels" className="btn btn-primary h-9 px-4 text-sm">
                <Youtube size={15} />
                Connect a channel
              </Link>
            ) : (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setStatus("all");
                  setQuery("");
                  setChannelId("");
                }}
              >
                Clear filters
              </Button>
            )
          }
        />
      )}
    </div>
  );
}
