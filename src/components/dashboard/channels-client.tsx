"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Link2,
  Plus,
  ShieldCheck,
  Trash2,
  Zap,
} from "lucide-react";
import { Youtube } from "@/components/brand/icons";
import { Avatar, Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { EmptyState } from "@/components/ui/feedback";
import { Modal } from "@/components/ui/interactive";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/components/ui/toast";
import { formatNumber } from "@/lib/utils";
import type { Channel } from "@/lib/db/types";

const ERROR_MESSAGES: Record<string, string> = {
  authorization_denied: "You declined the Google authorization. Nothing was connected.",
  invalid_state: "The OAuth state didn't match (possible CSRF or expired tab). Please try again.",
  not_configured: "Google OAuth credentials are not configured on the server yet.",
  no_channels: "No channels were found on that Google account.",
  exchange_failed: "Google token exchange failed. Check the server credentials and try again.",
};

export function ChannelsClient({
  channels,
  configured,
  connectedParam,
  errorParam,
}: {
  channels: Channel[];
  configured: boolean;
  connectedParam?: string;
  errorParam?: string;
}) {
  const router = useRouter();
  const toast = useToast();

  const [addOpen, setAddOpen] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const [title, setTitle] = useState("");
  const [handle, setHandle] = useState("");
  const [subscribers, setSubscribers] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  async function connect() {
    setConnecting(true);
    try {
      const res = await fetch("/api/youtube/oauth/url");
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.message ?? data.error ?? "Could not start the Google connect flow.");
        setConnecting(false); // never leave the button spinning after an error
        return;
      }
      window.location.href = data.url;
    } catch {
      toast.error("Network error while starting the connect flow.");
      setConnecting(false);
    }
  }

  async function addChannel(e: React.FormEvent) {
    e.preventDefault();
    const nextErrors: Record<string, string> = {};
    if (title.trim().length < 2) nextErrors.title = "Enter the channel name.";
    const h = handle.trim().startsWith("@") ? handle.trim() : `@${handle.trim()}`;
    if (!/^@[a-zA-Z0-9._-]{2,40}$/.test(h))
      nextErrors.handle = "Enter a valid handle, e.g. @yourchannel.";
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setSaving(true);
    try {
      const res = await fetch("/api/channels", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          handle: h,
          subscribers: Number(subscribers) || 0,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrors(data.fields ?? {});
        toast.error(data.error ?? "Could not add the channel.");
        return;
      }
      toast.success(`${data.channel.title} added to your workspace.`);
      setAddOpen(false);
      setTitle("");
      setHandle("");
      setSubscribers("");
      router.refresh();
    } catch {
      toast.error("Network error — please try again.");
    } finally {
      setSaving(false);
    }
  }

  /** Per-channel engine switch — pauses/resumes background automation. */
  async function toggleAutomation(channel: Channel) {
    setTogglingId(channel.id);
    try {
      const res = await fetch(`/api/channels/${channel.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ automation_enabled: !channel.automationEnabled }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error ?? "Could not update the channel.");
        return;
      }
      toast.success(
        channel.automationEnabled
          ? `Automation paused for ${channel.title} — no syncs or replies.`
          : `Automation enabled for ${channel.title}.`
      );
      router.refresh();
    } catch {
      toast.error("Network error — please try again.");
    } finally {
      setTogglingId(null);
    }
  }

  async function remove(channel: Channel) {
    try {
      const res = await fetch(`/api/channels/${channel.id}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        toast.error(data.error ?? "Could not remove the channel.");
        return;
      }
      toast.success(
        channel.source === "oauth"
          ? `${channel.title} disconnected — Google access revoked.`
          : `${channel.title} removed.`
      );
      setDeletingId(null);
      router.refresh();
    } catch {
      toast.error("Network error — please try again.");
    }
  }

  return (
    <div className="anim-fade-in space-y-4">
      {connectedParam && (
        <div className="flex items-start gap-3 rounded-xl border border-ok-400/25 bg-ok-400/8 px-4 py-3.5 text-[13.5px] text-ok-400">
          <CheckCircle2 size={17} className="mt-0.5 shrink-0" />
          <span>
            {connectedParam} channel{connectedParam === "1" ? "" : "s"} connected via Google.
            Live comment sync is enabled.
          </span>
        </div>
      )}
      {errorParam && ERROR_MESSAGES[errorParam] && (
        <div className="flex items-start gap-3 rounded-xl border border-accent-500/30 bg-accent-500/8 px-4 py-3.5 text-[13.5px] text-accent-300">
          <AlertTriangle size={17} className="mt-0.5 shrink-0" />
          <span>{ERROR_MESSAGES[errorParam]}</span>
        </div>
      )}

      {/* Connect panel */}
      {!configured ? (
        <div className="card overflow-hidden">
          <div className="flex flex-col gap-6 p-6 lg:flex-row lg:items-center">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-accent-500/25 bg-accent-500/10 text-accent-400">
              <ShieldCheck size={22} />
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="text-[15px] font-semibold text-zinc-100">
                Connect Google OAuth to enable one-click channel connection
              </h3>
              <p className="mt-1.5 text-[13.5px] leading-relaxed text-zinc-500">
                The full OAuth 2.0 flow is implemented — it activates as soon as you add your
                Google client credentials to the server environment. Until then you can add
                channels manually below.
              </p>
              <div className="mt-3 overflow-x-auto rounded-lg border border-white/8 bg-black/50 p-3.5 font-mono text-[12px] leading-relaxed text-zinc-400">
                <span className="text-zinc-600"># .env.local</span>
                <br />
                <span className="text-ok-400">YOUTUBE_CLIENT_ID</span>=your_client_id
                <br />
                <span className="text-ok-400">YOUTUBE_CLIENT_SECRET</span>=your_client_secret
                <br />
                <span className="text-zinc-600">
                  # redirect URI:{" "}
                  {"{SITE_URL}"}/api/youtube/oauth/callback
                </span>
              </div>
              <a
                href="https://console.cloud.google.com/apis/credentials"
                target="_blank"
                rel="noopener noreferrer"
                className="mt-3 inline-flex items-center gap-1.5 text-[13px] font-medium text-accent-400 hover:text-accent-300"
              >
                Open Google Cloud Console
                <span aria-hidden>↗</span>
              </a>
            </div>
            <Button variant="secondary" disabled className="shrink-0">
              <Link2 size={15} />
              Connect (not configured)
            </Button>
          </div>
        </div>
      ) : (
        <div className="card flex flex-col gap-4 p-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-4">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-accent-500/12 text-accent-400">
              <Youtube size={20} />
            </div>
            <div>
              <h3 className="text-[15px] font-semibold text-zinc-100">
                Connect with Google
              </h3>
              <p className="mt-1 text-[13.5px] text-zinc-500">
                Official OAuth 2.0 · read + comment scopes · revoke anytime at{" "}
                <a
                  href="https://myaccount.google.com/permissions"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-zinc-400 underline-offset-2 hover:text-zinc-200 hover:underline"
                >
                  Google permissions
                </a>
              </p>
            </div>
          </div>
          <Button onClick={connect} loading={connecting} className="shrink-0">
            <Youtube size={16} />
            Connect channel
          </Button>
        </div>
      )}

      {/* Channel list */}
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold uppercase tracking-wider text-zinc-500">
          Connected channels ({channels.length})
        </h3>
        <Button variant="secondary" size="sm" onClick={() => setAddOpen(true)}>
          <Plus size={14} />
          Add manually
        </Button>
      </div>

      {channels.length > 0 ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {channels.map((ch) => (
            <div key={ch.id} className="card card-hover relative overflow-hidden p-5">
              <div className="flex items-start justify-between gap-3">
                <Avatar name={ch.title} hue={ch.avatarHue} size={44} src={ch.thumbnailUrl} />
                <div className="flex items-center gap-2">
                  <Badge tone={ch.status === "connected" ? "green" : "amber"} dot>
                    {ch.status === "connected" ? "Connected" : "Pending sync"}
                  </Badge>
                </div>
              </div>
              <h4 className="mt-3.5 truncate text-[15px] font-semibold text-zinc-100">
                {ch.title}
              </h4>
              <p className="truncate text-[13px] text-zinc-500">{ch.handle}</p>
              {ch.youtubeId && (
                <p
                  className="mt-1 truncate font-mono text-[11px] text-zinc-600"
                  title={`Channel ID: ${ch.youtubeId}`}
                >
                  ID {ch.youtubeId}
                </p>
              )}

              {ch.source === "oauth" && (
                <div className="mt-4 flex items-center justify-between rounded-xl border border-white/8 bg-black/25 px-3 py-2.5">
                  <span className="flex items-center gap-2 text-[12.5px] text-zinc-400">
                    <Zap
                      size={13}
                      className={ch.automationEnabled ? "text-accent-400" : "text-zinc-600"}
                    />
                    {ch.automationEnabled ? "Engine syncing" : "Engine paused"}
                    {ch.lastSyncedAt && (
                      <span className="text-zinc-600" title={ch.lastSyncedAt}>
                        · {new Date(ch.lastSyncedAt).toLocaleString()}
                      </span>
                    )}
                  </span>
                  <Switch
                    checked={ch.automationEnabled}
                    disabled={togglingId === ch.id}
                    label={`Toggle automation for ${ch.title}`}
                    onChange={() => void toggleAutomation(ch)}
                  />
                </div>
              )}

              <div className="mt-4 flex items-center justify-between border-t border-white/8 pt-3.5">
                <div>
                  <p className="text-lg font-semibold tracking-tight text-white">
                    {ch.subscribersHidden ? "Hidden" : formatNumber(ch.subscribers)}
                  </p>
                  <p className="text-[11px] uppercase tracking-wider text-zinc-600">
                    {ch.subscribersHidden ? "subscriber count" : "subscribers"}
                  </p>
                </div>
                <div className="text-right">
                  <Badge tone={ch.source === "oauth" ? "blue" : "neutral"}>
                    {ch.source === "oauth" ? "Google OAuth" : "Manual"}
                  </Badge>
                  <p className="mt-1.5 font-mono text-[10.5px] text-zinc-600">
                    added {new Date(ch.connectedAt).toLocaleDateString()}
                  </p>
                </div>
              </div>

              <div className="mt-4">
                {deletingId === ch.id ? (
                  <div className="flex gap-2">
                    <Button
                      variant="danger"
                      size="sm"
                      className="flex-1"
                      onClick={() => remove(ch)}
                    >
                      {ch.source === "oauth" ? "Disconnect" : "Confirm remove"}
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setDeletingId(null)}>
                      Cancel
                    </Button>
                  </div>
                ) : (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="w-full text-zinc-600 hover:text-accent-400"
                    onClick={() => setDeletingId(ch.id)}
                  >
                    <Trash2 size={14} />
                    {ch.source === "oauth" ? "Disconnect channel" : "Remove channel"}
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <EmptyState
          icon={<Youtube size={22} />}
          title="No channels yet"
          description={
            configured
              ? "Connect with Google to import your channels, or add one manually to explore the workspace."
              : "Add a channel manually to explore the workspace, or configure Google OAuth for live sync."
          }
          action={
            <div className="flex gap-2.5">
              <Button size="sm" onClick={() => setAddOpen(true)}>
                <Plus size={14} />
                Add manually
              </Button>
              {configured && (
                <Button size="sm" variant="secondary" onClick={connect} loading={connecting}>
                  <Youtube size={14} />
                  Connect with Google
                </Button>
              )}
            </div>
          }
        />
      )}

      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Add a channel manually"
        description="Creates a real channel record in your workspace. Connect Google OAuth later to enable live comment sync."
      >
        <form onSubmit={addChannel} className="space-y-4">
          <Field label="Channel name" htmlFor="ch-title" error={errors.title}>
            <Input
              id="ch-title"
              placeholder="My Gaming Channel"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </Field>
          <Field
            label="Handle"
            htmlFor="ch-handle"
            error={errors.handle}
            hint="The @handle shown on your channel page"
          >
            <Input
              id="ch-handle"
              placeholder="@yourchannel"
              value={handle}
              onChange={(e) => setHandle(e.target.value)}
            />
          </Field>
          <Field label="Subscribers (optional)" htmlFor="ch-subs">
            <Input
              id="ch-subs"
              type="number"
              min={0}
              placeholder="12500"
              value={subscribers}
              onChange={(e) => setSubscribers(e.target.value)}
            />
          </Field>
          <div className="flex justify-end gap-2.5 pt-1">
            <Button type="button" variant="secondary" onClick={() => setAddOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={saving}>
              Add channel
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
