"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  KeyRound,
  MessageSquare,
  Pencil,
  RefreshCcw,
  Search,
  Send,
  SkipForward,
  Sparkles,
  Tag,
  X,
} from "lucide-react";
import { Youtube } from "@/components/brand/icons";
import { Avatar, Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { EmptyState } from "@/components/ui/feedback";
import { Segmented } from "@/components/ui/interactive";
import { useToast } from "@/components/ui/toast";
import { cn, timeAgo } from "@/lib/utils";
import type {
  Channel,
  CommentClassification,
  CommentRecord,
  CommentStatus,
} from "@/lib/db/types";

type StatusFilter = "all" | CommentStatus | "pending";
type ClassFilter = "all" | "unclassified" | CommentClassification;

interface PageData {
  items: CommentRecord[];
  total: number;
  page: number;
  pageSize: number;
  counts: { all: number; new: number; replied: number; resolved: number; skipped: number; pending: number };
}

const STATUS_LABEL: Record<CommentStatus, string> = {
  new: "New",
  replied: "Replied",
  resolved: "Resolved",
  skipped: "Skipped",
};

const STATUS_TONE: Record<CommentStatus, "amber" | "green" | "neutral" | "blue"> = {
  new: "amber",
  replied: "green",
  resolved: "neutral",
  skipped: "blue",
};

const CLASS_LABEL: Record<CommentClassification, string> = {
  positive: "Positive",
  question: "Question",
  suggestion: "Suggestion",
  negative: "Negative",
  spam: "Spam",
  abusive: "Abusive",
  unclear: "Unclear",
};

const CLASS_TONE: Record<
  CommentClassification,
  "green" | "blue" | "purple" | "amber" | "red" | "neutral"
> = {
  positive: "green",
  question: "blue",
  suggestion: "purple",
  negative: "amber",
  spam: "red",
  abusive: "red",
  unclear: "neutral",
};

const REPLY_STATUS_LABEL: Record<string, { label: string; tone: "neutral" | "blue" | "green" | "red" }> = {
  draft: { label: "Draft", tone: "neutral" },
  approved: { label: "Approved", tone: "blue" },
  published: { label: "Published", tone: "green" },
  rejected: { label: "Rejected", tone: "red" },
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Deterministic, locale-independent date (hydration-safe). */
function shortDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return null;
  return `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]}`;
}

export function CommentsClient({
  initial,
  channels,
  hasKeys,
  autoMode,
}: {
  initial: PageData;
  channels: Channel[];
  hasKeys: boolean;
  autoMode: boolean;
}) {
  const toast = useToast();

  const [data, setData] = useState<PageData>(initial);
  const [status, setStatus] = useState<StatusFilter>("all");
  const [classification, setClassification] = useState<ClassFilter>("all");
  const [channelId, setChannelId] = useState("");
  const [query, setQuery] = useState("");
  const [loadingList, setLoadingList] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [composerId, setComposerId] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [openThreads, setOpenThreads] = useState<Record<string, boolean>>({});

  const skipFirstFetch = useRef(true);
  const prevQuery = useRef(query);

  const comments = data.items;
  const previewOnly = comments.length > 0 && comments.every((c) => c.preview);
  const oauthChannels = channels.filter(
    (ch) => ch.source === "oauth" && ch.status === "connected"
  );
  const totalPages = Math.max(1, Math.ceil(data.total / data.pageSize));

  async function fetchList(pageOverride?: number): Promise<void> {
    const requestedPage = pageOverride ?? data.page;
    setLoadingList(true);
    try {
      const qs = new URLSearchParams({
        classification,
        page: String(requestedPage),
        pageSize: String(data.pageSize),
      });
      // "pending" is the approval queue: comments whose reply is a draft.
      if (status === "pending") qs.set("replyStatus", "draft");
      else qs.set("status", status);
      if (channelId) qs.set("channelId", channelId);
      if (query.trim()) qs.set("q", query.trim());
      const res = await fetch(`/api/comments?${qs.toString()}`);
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(body.error ?? "Could not load comments.");
        return;
      }
      const total = body.total ?? 0;
      const pageSize = body.pageSize ?? 20;
      const page = body.page ?? requestedPage;
      // Filters/actions can shrink the result set — fall back to page 1.
      if ((body.comments ?? []).length === 0 && page > 1 && total > 0) {
        setLoadingList(false);
        return fetchList(1);
      }
      setData({
        items: body.comments ?? [],
        total,
        page,
        pageSize,
        counts: body.counts ?? data.counts,
      });
    } catch {
      toast.error("Network error — please try again.");
    } finally {
      setLoadingList(false);
    }
  }

  /** Refetch using the CURRENT filter state (after an action or sync). */
  function reload(): Promise<void> {
    return fetchList(data.page);
  }

  // One debounced effect drives search, filters, classification and paging.
  useEffect(() => {
    if (skipFirstFetch.current) {
      skipFirstFetch.current = false;
      return;
    }
    const isSearch = prevQuery.current !== query;
    prevQuery.current = query;
    const timer = setTimeout(() => {
      void fetchList();
    }, isSearch ? 350 : 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, classification, channelId, query, data.page]);

  function applyFilter(patch: Partial<{ status: StatusFilter; classification: ClassFilter; channelId: string }>) {
    if (patch.status !== undefined) setStatus(patch.status);
    if (patch.classification !== undefined) setClassification(patch.classification);
    if (patch.channelId !== undefined) setChannelId(patch.channelId);
    setData((d) => (d.page === 1 ? d : { ...d, page: 1 }));
  }

  async function runAction(
    comment: CommentRecord,
    body: Record<string, unknown>,
    opts: { busy?: boolean } = {}
  ): Promise<{ ok: boolean; data: Record<string, unknown> }> {
    if (opts.busy !== false) setBusyId(comment.id);
    try {
      const res = await fetch(`/api/comments/${comment.id}/reply`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 400 && data.fields?.key) setBanner(data.fields.key);
        else toast.error(data.error ?? "The action could not be completed.");
        return { ok: false, data };
      }
      return { ok: true, data };
    } catch {
      toast.error("Network error — please try again.");
      return { ok: false, data: {} };
    } finally {
      if (opts.busy !== false) setBusyId(null);
    }
  }

  async function syncComments() {
    setSyncing(true);
    setBanner(null);
    try {
      const res = await fetch("/api/comments/sync", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ maxVideos: 10 }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setBanner(body.error ?? "Sync failed.");
        toast.error(body.error ?? "Sync failed.");
        return;
      }
      const summary = body.summary;
      const errors = (summary?.results ?? []).flatMap(
        (r: { notes: { level: string; message: string }[] }) =>
          r.notes.filter((n) => n.level === "error").map((n) => n.message)
      );
      setBanner(errors.length > 0 ? errors.join(" · ") : null);
      toast.success(
        `Synced ${summary.totals.newComments} new · ${summary.totals.updatedComments} updated · ${summary.totals.repliesFetched} replies fetched.`
      );
      await fetchList(1);
    } catch {
      toast.error("Network error — please try again.");
    } finally {
      setSyncing(false);
    }
  }

  async function classify(comment: CommentRecord) {
    setBusyId(comment.id);
    try {
      const res = await fetch(`/api/comments/${comment.id}/classify`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 400 && body.fields?.key) setBanner(body.fields.key);
        else toast.error(body.error ?? "Could not classify this comment.");
        return;
      }
      toast.success(`Classified as ${CLASS_LABEL[body.classification as CommentClassification]}.`);
      await reload();
    } catch {
      toast.error("Network error — please try again.");
    } finally {
      setBusyId(null);
    }
  }

  async function generate(comment: CommentRecord, regenerate = false) {
    const { ok, data: body } = await runAction(comment, {
      action: regenerate ? "regenerate" : "generate",
    });
    if (!ok) return;
    if (body.published) {
      toast.success(
        comment.preview
          ? "Draft generated and saved to the sample comment."
          : "Draft generated and published to YouTube (automatic mode)."
      );
    } else if (body.publishError) {
      toast.error(String(body.publishError));
    } else if (body.notice) {
      toast.success(String(body.notice));
    } else {
      toast.success(regenerate ? "Draft regenerated." : "Draft generated — review, then approve.");
    }
    setComposerId(comment.id);
    setText(String(body.text ?? ""));
    await reload();
  }

  async function saveEdit(comment: CommentRecord) {
    if (text.trim().length < 2) {
      toast.error("Write a reply before saving.");
      return;
    }
    const { ok } = await runAction(comment, { action: "edit", text: text.trim() });
    if (!ok) return;
    toast.success("Draft saved.");
    setComposerId(null);
    await reload();
  }

  async function approve(comment: CommentRecord) {
    const { ok } = await runAction(comment, { action: "approve" });
    if (!ok) return;
    toast.success("Reply approved — ready to publish.");
    await reload();
  }

  async function reject(comment: CommentRecord) {
    const { ok } = await runAction(comment, { action: "reject" });
    if (!ok) return;
    toast.success("Reply rejected.");
    setComposerId(null);
    await reload();
  }

  async function publish(comment: CommentRecord) {
    const { ok } = await runAction(comment, { action: "publish" });
    if (!ok) return;
    toast.success(
      comment.preview ? "Reply saved to the sample comment." : "Reply published to YouTube."
    );
    await reload();
  }

  async function skip(comment: CommentRecord) {
    setBusyId(comment.id);
    try {
      const res = await fetch(`/api/comments/${comment.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: "skipped" }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(body.error ?? "Could not skip this comment.");
        return;
      }
      toast.success("Comment skipped.");
      await reload();
    } catch {
      toast.error("Network error — please try again.");
    } finally {
      setBusyId(null);
    }
  }

  async function setStatusValue(comment: CommentRecord, next: CommentStatus) {
    setBusyId(comment.id);
    try {
      const res = await fetch(`/api/comments/${comment.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: next }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        toast.error(body.error ?? "Could not update the comment.");
        return;
      }
      await reload();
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

  function openComposer(comment: CommentRecord) {
    setComposerId(comment.id);
    setText(comment.reply?.text ?? "");
    setBanner(null);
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
            and sync to load live comments via the YouTube Data API.
          </span>
        </div>
      )}
      {autoMode && (
        <div className="flex items-start gap-3 rounded-xl border border-blue-400/25 bg-blue-400/8 px-4 py-3.5 text-[13.5px] text-blue-300">
          <Bot size={17} className="mt-0.5 shrink-0" />
          <span>
            <strong className="font-semibold">Automatic mode is ON.</strong> Generated replies
            are published to YouTube immediately (still respecting quiet hours and your daily
            cap).{" "}
            <Link href="/dashboard/automation" className="underline underline-offset-2">
              Automation settings
            </Link>
          </span>
        </div>
      )}
      {!hasKeys && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-accent-500/25 bg-accent-500/8 px-4 py-3.5 text-[13.5px] text-accent-300">
          <KeyRound size={17} className="shrink-0" />
          <span className="flex-1">
            Add an AI API key to classify comments and generate reply drafts with your own
            OpenAI, Anthropic or Gemini account.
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
          <button
            type="button"
            onClick={() => setBanner(null)}
            aria-label="Dismiss"
            className="text-accent-400 transition hover:text-accent-300"
          >
            <X size={15} />
          </button>
        </div>
      )}

      {/* Toolbar */}
      <div className="card flex flex-col gap-3.5 p-4 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <Segmented<StatusFilter>
            value={status}
            onChange={(next) => applyFilter({ status: next })}
            options={[
              { value: "all", label: `All ${data.counts.all}` },
              { value: "new", label: `New ${data.counts.new}` },
              { value: "pending", label: `Queue ${data.counts.pending ?? 0}` },
              { value: "replied", label: `Replied ${data.counts.replied}` },
              { value: "resolved", label: `Resolved ${data.counts.resolved}` },
              { value: "skipped", label: `Skipped ${data.counts.skipped}` },
            ]}
          />
          <select
            value={classification}
            onChange={(e) => applyFilter({ classification: e.target.value as ClassFilter })}
            className="input h-9 w-auto py-1.5 text-[13px]"
            aria-label="Filter by classification"
          >
            <option value="all">All categories</option>
            <option value="unclassified">Unclassified</option>
            {(Object.keys(CLASS_LABEL) as CommentClassification[]).map((c) => (
              <option key={c} value={c}>
                {CLASS_LABEL[c]}
              </option>
            ))}
          </select>
          {channels.length > 1 && (
            <select
              value={channelId}
              onChange={(e) => applyFilter({ channelId: e.target.value })}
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
          {oauthChannels.length > 0 && (
            <Button size="sm" variant="secondary" loading={syncing} onClick={syncComments}>
              {!syncing && <RefreshCcw size={14} />}
              Sync comments
            </Button>
          )}
        </div>
        <div className="relative xl:w-72">
          <Search
            size={15}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-zinc-600"
          />
          <Input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setData((d) => (d.page === 1 ? d : { ...d, page: 1 }));
            }}
            placeholder="Search comments, authors, videos…"
            className="h-9 pl-9 text-[13px]"
            aria-label="Search comments"
          />
        </div>
      </div>

      {/* List */}
      {comments.length > 0 ? (
        <>
          <div className={cn("space-y-3", loadingList && "opacity-60 transition-opacity")}>
            {comments.map((c) => {
              const channel = channels.find((ch) => ch.id === c.channelId);
              const composing = composerId === c.id;
              const busy = busyId === c.id;
              const replyState = c.reply?.status;
              const replyMeta = replyState ? REPLY_STATUS_LABEL[replyState] : null;
              const thread = c.existingReplies ?? [];
              const threadOpen = openThreads[c.id];
              const commentDate = shortDate(c.publishedAt) ?? shortDate(c.createdAt);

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
                          {c.authorHandle && (
                            <span className="text-[12.5px] text-zinc-600">{c.authorHandle}</span>
                          )}
                          <span className="font-mono text-[11px] text-zinc-700">
                            {commentDate ?? timeAgo(c.createdAt)}
                          </span>
                          {c.classification ? (
                            <Badge tone={CLASS_TONE[c.classification]}>
                              {CLASS_LABEL[c.classification]}
                            </Badge>
                          ) : (
                            <Button
                              size="sm"
                              variant="ghost"
                              loading={busy}
                              onClick={() => classify(c)}
                              className="h-6 px-2 text-[11.5px]"
                            >
                              {!busy && <Tag size={11.5} />}
                              Classify
                            </Button>
                          )}
                          <Badge tone={STATUS_TONE[c.status]}>{STATUS_LABEL[c.status]}</Badge>
                          {c.preview && <Badge tone="purple">sample</Badge>}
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

                        {/* Existing replies on the YouTube thread */}
                        {thread.length > 0 && (
                          <div className="mt-2.5">
                            <button
                              type="button"
                              onClick={() =>
                                setOpenThreads((m) => ({ ...m, [c.id]: !m[c.id] }))
                              }
                              className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-zinc-500 transition hover:text-zinc-300"
                            >
                              {threadOpen ? (
                                <ChevronDown size={13} />
                              ) : (
                                <ChevronRight size={13} />
                              )}
                              {thread.length} repl{thread.length === 1 ? "y" : "ies"} on YouTube
                            </button>
                            {threadOpen && (
                              <div className="mt-2 space-y-2 rounded-lg border border-white/8 bg-black/25 p-3">
                                {thread.map((r) => (
                                  <div key={r.id} className="flex items-start gap-2.5">
                                    <Avatar name={r.author} hue={120} size={24} />
                                    <div className="min-w-0">
                                      <p className="text-[12.5px] font-medium text-zinc-300">
                                        {r.author}{" "}
                                        <span className="font-mono text-[10.5px] text-zinc-600">
                                          {shortDate(r.publishedAt) ?? ""}
                                        </span>
                                      </p>
                                      <p className="text-[13px] leading-relaxed text-zinc-400">
                                        {r.text}
                                      </p>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}

                        {/* Our reply + workflow state */}
                        {c.reply && !composing && (
                          <div
                            className={cn(
                              "mt-3 rounded-lg border p-3",
                              replyState === "published"
                                ? "border-ok-400/20 bg-ok-400/[0.05]"
                                : replyState === "rejected"
                                  ? "border-white/8 bg-white/[0.02] opacity-70"
                                  : "border-accent-500/20 bg-accent-500/[0.05]"
                            )}
                          >
                            <p className="flex items-center gap-2 font-mono text-[10.5px] uppercase tracking-wider text-zinc-500">
                              <CheckCircle2 size={11} className="text-accent-400" />
                              Your reply · {timeAgo(c.reply.createdAt)}
                              {c.reply.source === "engine" && (
                                <Badge tone="purple">auto-draft</Badge>
                              )}
                              {replyMeta && (
                                <Badge tone={replyMeta.tone}>{replyMeta.label}</Badge>
                              )}
                            </p>
                            <p
                              className={cn(
                                "mt-1.5 text-[13.5px] leading-relaxed",
                                replyState === "rejected" ? "text-zinc-500 line-through" : "text-zinc-300"
                              )}
                            >
                              {c.reply.text}
                            </p>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Actions */}
                    <div className="mt-3.5 flex flex-wrap items-center gap-2 pl-[54px]">
                      {(!c.reply || replyState === "rejected") && (
                        <Button
                          size="sm"
                          variant={c.status === "new" ? "primary" : "secondary"}
                          loading={busy}
                          onClick={() => generate(c, replyState === "rejected")}
                        >
                          {!busy && <Sparkles size={13.5} />}
                          {replyState === "rejected" ? "Generate again" : "Generate reply"}
                        </Button>
                      )}
                      {(replyState === "draft" || replyState === "approved") && (
                        <>
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => (composing ? setComposerId(null) : openComposer(c))}
                          >
                            <Pencil size={13} />
                            {composing ? "Close" : "Edit"}
                          </Button>
                          {replyState === "draft" && (
                            <>
                              <Button
                                size="sm"
                                variant="primary"
                                loading={busy}
                                onClick={() => approve(c)}
                              >
                                {!busy && <Check size={13.5} />}
                                Approve
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                loading={busy}
                                onClick={() => generate(c, true)}
                              >
                                {!busy && <RefreshCcw size={13.5} />}
                                Regenerate
                              </Button>
                            </>
                          )}
                          {replyState === "approved" && (
                            <Button
                              size="sm"
                              variant="primary"
                              loading={busy}
                              onClick={() => publish(c)}
                            >
                              {!busy && <Send size={13.5} />}
                              Publish
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="ghost"
                            loading={busy}
                            onClick={() => reject(c)}
                          >
                            {!busy && <X size={13.5} />}
                            Reject
                          </Button>
                        </>
                      )}
                      {replyState === "published" && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => copyText(c.reply?.text ?? "")}
                          className="text-zinc-600"
                        >
                          <Copy size={13.5} />
                          Copy reply
                        </Button>
                      )}
                      {c.status !== "skipped" && c.status !== "replied" && (
                        <Button
                          size="sm"
                          variant="ghost"
                          loading={busy}
                          onClick={() => skip(c)}
                          className="text-zinc-600"
                        >
                          {!busy && <SkipForward size={13.5} />}
                          Skip
                        </Button>
                      )}
                      {c.status !== "resolved" && c.status !== "replied" && (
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
                          onClick={() => generate(c, true)}
                          disabled={busy}
                          className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-accent-400 transition hover:text-accent-300 disabled:opacity-50"
                        >
                          <RefreshCcw size={12.5} className={cn(busy && "spin")} />
                          Regenerate
                        </button>
                      </div>
                      <textarea
                        value={text}
                        onChange={(e) => setText(e.target.value)}
                        rows={3}
                        placeholder="Edit the draft, or generate one first…"
                        className="input resize-y text-[14px] leading-relaxed"
                      />
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                        <p className="text-[11.5px] text-zinc-600">
                          {c.preview
                            ? "Saved locally to this sample comment."
                            : "Approve, then publish to YouTube via the Data API."}
                        </p>
                        <div className="flex gap-2.5">
                          <Button size="sm" variant="ghost" onClick={() => setComposerId(null)}>
                            Cancel
                          </Button>
                          <Button
                            size="sm"
                            loading={busy}
                            onClick={() => saveEdit(c)}
                            disabled={text.trim().length < 2}
                          >
                            {!busy && <Check size={13.5} />}
                            Save edit
                          </Button>
                        </div>
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>

          {/* Pagination */}
          <div className="card flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <p className="text-[12.5px] text-zinc-500">
              {data.total} comment{data.total === 1 ? "" : "s"} · page {data.page} of {totalPages}
            </p>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="secondary"
                disabled={data.page <= 1 || loadingList}
                onClick={() => setData((d) => ({ ...d, page: Math.max(1, d.page - 1) }))}
              >
                ← Prev
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={data.page >= totalPages || loadingList}
                onClick={() => setData((d) => ({ ...d, page: Math.min(totalPages, d.page + 1) }))}
              >
                Next →
              </Button>
            </div>
          </div>
        </>
      ) : (
        <EmptyState
          icon={<MessageSquare size={22} />}
          title={
            data.total === 0 && status === "all" && !query && classification === "all"
              ? "No comments yet"
              : "No comments match your filters"
          }
          description={
            data.total === 0 && status === "all" && !query && classification === "all"
              ? "Connect a channel and sync to pull real comments from your videos."
              : "Try a different status or category filter, or clear your search."
          }
          action={
            data.total === 0 && status === "all" && !query && classification === "all" ? (
              <Link href="/dashboard/channels" className="btn btn-primary h-9 px-4 text-sm">
                <Youtube size={15} />
                Connect a channel
              </Link>
            ) : (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  applyFilter({ status: "all", classification: "all", channelId: "" });
                  setQuery("");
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
