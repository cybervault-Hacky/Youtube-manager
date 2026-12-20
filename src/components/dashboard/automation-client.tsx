"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  AlertTriangle,
  KeyRound,
  Moon,
  PauseOctagon,
  Play,
  RefreshCcw,
  Save,
  Zap,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Input, Label, Textarea } from "@/components/ui/field";
import { ToggleRow } from "@/components/ui/switch";
import { useToast } from "@/components/ui/toast";
import { CATEGORY_KEYS } from "@/lib/db/types";
import type {
  AutomationSettings,
  AutomationStatus,
  EngineMode,
} from "@/lib/db/types";

function parseWords(value: string): string[] {
  return value
    .split(/[,\\n]/)
    .map((w) => w.trim())
    .filter(Boolean);
}

const MODE_OPTIONS: {
  id: EngineMode;
  title: string;
  description: string;
  badge: string;
}[] = [
  {
    id: "approval",
    title: "Manual approval queue",
    description:
      "AI discovers and drafts replies; nothing is sent until you approve each one. Recommended.",
    badge: "default",
  },
  {
    id: "automatic",
    title: "Fully automatic publishing",
    description:
      "AI replies post to YouTube on its own within your caps, quiet hours and category rules.",
    badge: "explicit opt-in",
  },
  {
    id: "off",
    title: "Engine off",
    description:
      "No background sync, no drafting, no publishing. Manual actions still work.",
    badge: "",
  },
];

const CATEGORY_LABEL: Record<string, string> = {
  positive: "Positive",
  question: "Question",
  suggestion: "Suggestion",
  negative: "Negative",
  spam: "Spam",
  abusive: "Abusive",
  unclear: "Unclear",
};

const ACTION_LABEL: Record<string, string> = {
  auto: "Auto-publish",
  queue: "Approval queue",
  skip: "Skip",
};

type KeyOption = { id: string; provider: string; label: string; model: string };

export function AutomationClient({
  automation,
  status: initialStatus,
  hasKeys,
  keys,
}: {
  automation: AutomationSettings;
  status: AutomationStatus;
  hasKeys: boolean;
  keys: KeyOption[];
}) {
  const router = useRouter();
  const toast = useToast();

  const [form, setForm] = useState<AutomationSettings>({ ...automation });
  const [status, setStatus] = useState<AutomationStatus>(initialStatus);
  const [blockedInput, setBlockedInput] = useState(automation.blockedWords.join(", "));
  const [keywordInput, setKeywordInput] = useState(automation.keywords.join(", "));
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [emergencyBusy, setEmergencyBusy] = useState(false);
  const [tickBusy, setTickBusy] = useState(false);

  useEffect(() => {
    setStatus(initialStatus);
  }, [initialStatus]);

  function patch(next: Partial<AutomationSettings>) {
    setForm((f) => ({ ...f, ...next }));
    setDirty(true);
  }

  /** Maps the 3-way mode selector onto the underlying explicit flags. */
  function selectMode(mode: EngineMode) {
    if (mode === "automatic") {
      if (!hasKeys) {
        toast.error("Add an AI API key before enabling automatic publishing.");
        return;
      }
      const confirmed = window.confirm(
        "Automatic publishing sends AI-written replies to YouTube WITHOUT asking you first.\n\n" +
          "Your daily cap, quiet hours, minimum delay and category rules still apply, and the emergency stop is always available.\n\n" +
          "Enable fully automatic publishing?"
      );
      if (!confirmed) return;
      patch({ engineEnabled: true, autoReply: true, reviewBeforeSend: false });
      return;
    }
    if (mode === "approval") {
      patch({ engineEnabled: true, autoReply: false, reviewBeforeSend: true });
      return;
    }
    patch({ engineEnabled: false });
  }

  async function save() {
    setSaving(true);
    try {
      const payload: AutomationSettings = {
        ...form,
        blockedWords: parseWords(blockedInput),
        keywords: parseWords(keywordInput),
      };
      const res = await fetch("/api/automation", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error ?? "Could not save automation settings.");
        return;
      }
      if (data.status) setStatus(data.status);
      toast.success("Automation settings saved.");
      setDirty(false);
      router.refresh();
    } catch {
      toast.error("Network error — please try again.");
    } finally {
      setSaving(false);
    }
  }

  async function toggleEmergency() {
    const stopping = !status.emergencyStop;
    if (stopping) {
      const confirmed = window.confirm(
        "EMERGENCY STOP freezes the engine right now: no syncs, no drafts, no publishes — including jobs already queued. Manual actions keep working.\n\nEngage emergency stop?"
      );
      if (!confirmed) return;
    }
    setEmergencyBusy(true);
    try {
      const res = await fetch("/api/automation/emergency", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ on: stopping }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error ?? "Could not change the emergency stop.");
        return;
      }
      if (data.status) setStatus(data.status);
      toast.success(stopping ? "Emergency stop engaged — engine frozen." : "Automation resumed.");
      router.refresh();
    } catch {
      toast.error("Network error — please try again.");
    } finally {
      setEmergencyBusy(false);
    }
  }

  async function runNow() {
    setTickBusy(true);
    try {
      const res = await fetch("/api/automation/tick", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ force: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error ?? "Could not run the engine.");
        return;
      }
      if (data.status) setStatus(data.status);
      const processed = data.result?.processed ?? 0;
      const enq =
        (data.result?.enqueued?.syncs ?? 0) + (data.result?.enqueued?.processes ?? 0);
      toast.success(
        processed === 0 && enq === 0
          ? "Nothing due right now."
          : `Engine ran: ${enq} queued, ${processed} processed.`
      );
      router.refresh();
    } catch {
      toast.error("Network error — please try again.");
    } finally {
      setTickBusy(false);
    }
  }

  const mode: EngineMode = !form.engineEnabled
    ? "off"
    : form.autoReply && !form.reviewBeforeSend
      ? "automatic"
      : "approval";

  return (
    <div className="grid gap-4 xl:grid-cols-[1.7fr_1fr]">
      {/* ── Live engine status ─────────────────────────────────────────── */}
      <div className="xl:col-span-2">
        <div
          className={`card p-5 sm:p-6 ${
            status.emergencyStop ? "border-red-500/40 bg-red-500/[0.04]" : ""
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="flex items-center gap-2 font-mono text-[10.5px] uppercase tracking-[0.16em] text-accent-400">
                <Zap size={12} />
                Engine status
              </p>
              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                <Badge tone={status.mode === "automatic" ? "red" : status.mode === "approval" ? "blue" : "neutral"} dot>
                  {status.mode === "automatic"
                    ? "Mode 1 · Fully automatic"
                    : status.mode === "approval"
                      ? "Mode 2 · Approval queue"
                      : "Engine off"}
                </Badge>
                {status.emergencyStop && <Badge tone="red">EMERGENCY STOP</Badge>}
                <Badge tone={status.scheduler.running ? "green" : "neutral"}>
                  {status.scheduler.running
                    ? `Background worker · every ${Math.round(status.scheduler.intervalMs / 1000)}s`
                    : "Background worker disabled"}
                </Badge>
                {status.lastTickAt && (
                  <Badge tone="neutral">
                    last run {new Date(status.lastTickAt).toLocaleTimeString()}
                  </Badge>
                )}
              </div>
              <p className="mt-2 text-[13px] text-zinc-500">
                Queue: <span className="text-zinc-300">{status.queue.pending} pending</span> ·{" "}
                <span className="text-zinc-300">{status.queue.running} running</span> ·{" "}
                <span className={status.queue.failed > 0 ? "text-red-400" : "text-zinc-300"}>
                  {status.queue.failed} failed
                </span>
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                loading={tickBusy}
                onClick={() => void runNow()}
                title="Run one engine pass right now (also forces channel syncs)"
              >
                {!tickBusy && <RefreshCcw size={14} />}
                Run now
              </Button>
              {status.emergencyStop ? (
                <Button
                  size="sm"
                  loading={emergencyBusy}
                  onClick={() => void toggleEmergency()}
                  className="bg-ok-500 text-white hover:bg-ok-400"
                >
                  {!emergencyBusy && <Play size={14} />}
                  Resume automation
                </Button>
              ) : (
                <Button
                  variant="danger"
                  size="sm"
                  loading={emergencyBusy}
                  onClick={() => void toggleEmergency()}
                  title="Instantly freeze all engine activity"
                >
                  {!emergencyBusy && <PauseOctagon size={14} />}
                  Emergency stop
                </Button>
              )}
            </div>
          </div>

          {(status.warnings.length > 0 || status.lastError) && (
            <div className="mt-4 space-y-2">
              {status.warnings.map((w) => (
                <p
                  key={w}
                  className="flex items-start gap-2.5 rounded-xl border border-amber-500/25 bg-amber-500/[0.06] px-3.5 py-2.5 text-[13px] text-amber-300"
                >
                  <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                  {w}
                </p>
              ))}
              {status.lastError && (
                <div className="rounded-xl border border-red-500/30 bg-red-500/[0.06] px-3.5 py-2.5">
                  <p className="flex items-center gap-2 text-[13px] font-medium text-red-300">
                    <AlertTriangle size={14} />
                    Last engine error · {status.lastError.type}
                  </p>
                  <p className="mt-1 break-words font-mono text-[12px] leading-relaxed text-red-300/80">
                    {status.lastError.message}
                  </p>
                  <p className="mt-1.5 font-mono text-[10.5px] text-zinc-600">
                    {new Date(status.lastError.at).toLocaleString()}
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* ── Left column ─────────────────────────────────────────────────── */}
      <div className="space-y-4">
        {!hasKeys && (
          <div className="flex items-center gap-3 rounded-xl border border-accent-500/25 bg-accent-500/8 px-4 py-3.5 text-[13.5px] text-accent-300">
            <KeyRound size={16} className="shrink-0" />
            <span className="flex-1">
              The engine needs an AI API key to classify comments and draft replies.
            </span>
            <Link href="/dashboard/api-settings" className="btn btn-secondary h-8 px-3.5 text-[13px]">
              Add key
            </Link>
          </div>
        )}

        {/* Mode selector — approval is the default, full auto is explicit */}
        <div className="card p-5 sm:p-6">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-[15px] font-semibold text-zinc-100">Reply mode</h3>
              <p className="mt-0.5 text-[13px] text-zinc-500">
                How much autonomy the background engine has.
              </p>
            </div>
            {mode === "automatic" ? (
              <Badge tone="red" dot>Full auto</Badge>
            ) : mode === "approval" ? (
              <Badge tone="blue" dot>Approval queue</Badge>
            ) : (
              <Badge tone="neutral" dot>Off</Badge>
            )}
          </div>

          <div className="mt-4 space-y-2.5">
            {MODE_OPTIONS.map((opt) => {
              const active = mode === opt.id;
              const disabled = opt.id === "automatic" && !hasKeys;
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={disabled}
                  onClick={() => selectMode(opt.id)}
                  className={`w-full rounded-xl border px-4 py-3.5 text-left transition ${
                    active
                      ? opt.id === "automatic"
                        ? "border-red-500/50 bg-red-500/[0.06]"
                        : "border-accent-500/50 bg-accent-500/[0.06]"
                      : "border-white/8 bg-white/[0.02] hover:border-white/20"
                  } ${disabled ? "cursor-not-allowed opacity-50" : ""}`}
                >
                  <span className="flex items-center justify-between gap-3">
                    <span className={`text-[14px] font-medium ${active ? "text-white" : "text-zinc-300"}`}>
                      {opt.title}
                    </span>
                    <span className="flex items-center gap-2">
                      {opt.badge && (
                        <Badge tone={opt.id === "automatic" ? "red" : opt.id === "approval" ? "blue" : "neutral"}>
                          {opt.badge}
                        </Badge>
                      )}
                      <span
                        className={`inline-block h-3.5 w-3.5 rounded-full border-2 ${
                          active ? "border-accent-400 bg-accent-400" : "border-zinc-600"
                        }`}
                      />
                    </span>
                  </span>
                  <span className="mt-1 block text-[12.5px] leading-snug text-zinc-500">
                    {disabled ? "Add an AI API key to enable automatic publishing." : opt.description}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Background engine settings */}
        <div className="card p-5 sm:p-6">
          <h3 className="text-[15px] font-semibold text-zinc-100">Background engine</h3>
          <p className="mt-0.5 text-[13px] text-zinc-500">
            Runs on the server — closing this tab never stops or duplicates the work.
          </p>

          <div className="mt-4 grid gap-5 sm:grid-cols-2">
            <Field
              label="Channel sync interval (minutes)"
              htmlFor="sync-int"
              hint="How often the engine checks for new comments"
            >
              <Input
                id="sync-int"
                type="number"
                min={1}
                max={1440}
                value={form.syncIntervalMinutes}
                onChange={(e) => patch({ syncIntervalMinutes: Number(e.target.value) })}
              />
            </Field>
            <Field
              label="Min delay between replies (seconds)"
              htmlFor="min-delay"
              hint="Pacing guard between automatic publishes"
            >
              <Input
                id="min-delay"
                type="number"
                min={0}
                max={3600}
                value={form.minDelaySeconds}
                onChange={(e) => patch({ minDelaySeconds: Number(e.target.value) })}
              />
            </Field>
            <Field
              label="Max AI retries per comment"
              htmlFor="max-retries"
              hint="Generation attempts before the engine gives up"
            >
              <Input
                id="max-retries"
                type="number"
                min={0}
                max={5}
                value={form.maxGenerationRetries}
                onChange={(e) => patch({ maxGenerationRetries: Number(e.target.value) })}
              />
            </Field>
            <Field label="AI key for the engine" htmlFor="engine-key" hint="Empty = most recent key">
              <select
                id="engine-key"
                className="input h-10 w-full px-3 text-[14px]"
                value={form.aiKeyId ?? ""}
                onChange={(e) => patch({ aiKeyId: e.target.value || null })}
              >
                <option value="">Newest key</option>
                {keys.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.label || k.provider} · {k.model}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          <div className="mt-4 divide-y divide-white/[0.06]">
            <ToggleRow
              title="Review spam before anything is sent"
              description="Spam-classified comments always land in the approval queue, never auto-published."
              checked={form.reviewSpam}
              onChange={(v) => patch({ reviewSpam: v })}
            />
            <ToggleRow
              title="Review abusive before anything is sent"
              description="Abusive-classified comments always land in the approval queue."
              checked={form.reviewAbusive}
              onChange={(v) => patch({ reviewAbusive: v })}
            />
          </div>
        </div>

        {/* Category rules */}
        <div className="card p-5 sm:p-6">
          <h3 className="text-[15px] font-semibold text-zinc-100">Category rules</h3>
          <p className="mt-0.5 text-[13px] text-zinc-500">
            What the engine does with each AI classification.
          </p>
          <div className="mt-4 divide-y divide-white/[0.06]">
            {CATEGORY_KEYS.map((key) => (
              <div key={key} className="flex items-center justify-between gap-3 py-2.5">
                <span className="text-[13.5px] text-zinc-300">{CATEGORY_LABEL[key]}</span>
                <select
                  className="input h-8 w-auto py-1 text-[12.5px]"
                  value={form.categoryRules[key]}
                  onChange={(e) =>
                    patch({
                      categoryRules: {
                        ...form.categoryRules,
                        [key]: e.target.value as AutomationSettings["categoryRules"][typeof key],
                      },
                    })
                  }
                  aria-label={`${CATEGORY_LABEL[key]} action`}
                >
                  {(Object.keys(ACTION_LABEL) as Array<keyof typeof ACTION_LABEL>).map((a) => (
                    <option key={a} value={a}>
                      {ACTION_LABEL[a]}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
          <p className="mt-3 text-[12px] text-zinc-600">
            “Auto-publish” only fires in fully automatic mode — in approval mode these rules decide
            what reaches your queue vs. what is skipped entirely.
          </p>
        </div>

        <div className="card p-5 sm:p-6">
          <h3 className="text-[15px] font-semibold text-zinc-100">Reply behaviour</h3>
          <p className="mt-0.5 text-[13px] text-zinc-500">
            Extra automation beyond drafting and publishing.
          </p>
          <div className="mt-2 divide-y divide-white/[0.06]">
            <ToggleRow
              title="Auto-resolve low-risk comments"
              description="Comments already answered by a pinned FAQ or marked positive close automatically."
              checked={form.autoResolve}
              onChange={(v) => patch({ autoResolve: v })}
            />
          </div>
        </div>

        <div className="card p-5 sm:p-6">
          <h3 className="text-[15px] font-semibold text-zinc-100">Guardrails</h3>
          <p className="mt-0.5 text-[13px] text-zinc-500">
            Hard limits applied to every automated action.
          </p>

          <div className="mt-5 space-y-6">
            <div>
              <div className="mb-2 flex items-center justify-between">
                <Label className="mb-0">Daily reply cap</Label>
                <span className="font-mono text-[11.5px] tabular-nums text-accent-400">
                  {form.maxRepliesPerDay} / day
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={200}
                step={5}
                value={form.maxRepliesPerDay}
                onChange={(e) => patch({ maxRepliesPerDay: Number(e.target.value) })}
                className="slider"
                style={{ ["--fill" as string]: `${(form.maxRepliesPerDay / 200) * 100}%` }}
                aria-label="Daily reply cap"
              />
              <div className="mt-1.5 flex justify-between font-mono text-[10.5px] text-zinc-600">
                <span>0 (off)</span>
                <span>200</span>
              </div>
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between">
                <Label className="mb-0">Sentiment threshold</Label>
                <span className="font-mono text-[11.5px] tabular-nums text-accent-400">
                  ≥ {form.sentimentThreshold}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={form.sentimentThreshold}
                onChange={(e) => patch({ sentimentThreshold: Number(e.target.value) })}
                className="slider"
                style={{ ["--fill" as string]: `${(form.sentimentThreshold / 100) * 100}%` }}
                aria-label="Sentiment threshold"
              />
              <p className="mt-1.5 text-[12px] text-zinc-500">
                Only comments scoring at or above this confidence are eligible for automation.
              </p>
            </div>

            <div className="rounded-xl border border-white/8 bg-black/30 p-4">
              <div className="flex items-center gap-2.5">
                <Moon size={15} className="text-info-400" />
                <ToggleRow
                  title="Quiet hours"
                  description="No automated replies are sent during this window."
                  checked={form.quietHoursEnabled}
                  onChange={(v) => patch({ quietHoursEnabled: v })}
                />
              </div>
              {form.quietHoursEnabled && (
                <div className="mt-1 grid grid-cols-2 gap-4">
                  <Field label="Start" htmlFor="q-start">
                    <Input
                      id="q-start"
                      type="time"
                      value={form.quietStart}
                      onChange={(e) => patch({ quietStart: e.target.value })}
                    />
                  </Field>
                  <Field label="End" htmlFor="q-end">
                    <Input
                      id="q-end"
                      type="time"
                      value={form.quietEnd}
                      onChange={(e) => patch({ quietEnd: e.target.value })}
                    />
                  </Field>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="card p-5 sm:p-6">
          <h3 className="text-[15px] font-semibold text-zinc-100">Keywords</h3>
          <div className="mt-4 grid gap-5 md:grid-cols-2">
            <Field
              label="Trigger keywords"
              htmlFor="kw"
              hint="Comma separated — comments containing these get priority"
            >
              <Textarea
                id="kw"
                rows={3}
                value={keywordInput}
                onChange={(e) => {
                  setKeywordInput(e.target.value);
                  setDirty(true);
                }}
                placeholder="sponsor, collab, pricing"
              />
            </Field>
            <Field
              label="Blocked words"
              htmlFor="bw"
              hint="Comments containing these are never auto-handled"
            >
              <Textarea
                id="bw"
                rows={3}
                value={blockedInput}
                onChange={(e) => {
                  setBlockedInput(e.target.value);
                  setDirty(true);
                }}
                placeholder="giveaway, free crypto"
              />
            </Field>
          </div>
        </div>

        <div className="flex items-center justify-between gap-4">
          <p className="text-[12px] text-zinc-600">
            {dirty ? "You have unsaved changes." : "All changes saved."}
          </p>
          <Button onClick={() => void save()} loading={saving} disabled={!dirty}>
            {!saving && <Save size={15} />}
            Save settings
          </Button>
        </div>
      </div>

      {/* ── Side panel ──────────────────────────────────────────────────── */}
      <div className="space-y-4">
        <div className="card p-5">
          <p className="flex items-center gap-2 font-mono text-[10.5px] uppercase tracking-[0.16em] text-accent-400">
            <Zap size={12} />
            Current mode
          </p>
          <p className="mt-3 text-lg font-semibold tracking-tight text-white">
            {mode === "automatic"
              ? "AI drafts → auto-publish"
              : mode === "approval"
                ? "AI drafts → your approval"
                : "Engine off"}
          </p>
          <p className="mt-1.5 text-[13px] leading-relaxed text-zinc-500">
            {mode === "automatic"
              ? `Up to ${form.maxRepliesPerDay} replies/day, ${form.minDelaySeconds}s min gap, quiet hours ${form.quietStart}–${form.quietEnd}.`
              : mode === "approval"
                ? "Every reply waits in the Queue tab until you approve and publish it."
                : "No background work — generate replies manually from the Comments page."}
          </p>
          <div className="mt-4 space-y-2 border-t border-white/8 pt-4 text-[12.5px] text-zinc-500">
            <p className="flex justify-between">
              <span>Queue depth</span>
              <span className="text-zinc-300">{status.queue.pending} pending</span>
            </p>
            <p className="flex justify-between">
              <span>Failed jobs</span>
              <span className={status.queue.failed > 0 ? "text-red-400" : "text-zinc-300"}>
                {status.queue.failed}
              </span>
            </p>
            <p className="flex justify-between">
              <span>Daily cap</span>
              <span className="text-zinc-300">{form.maxRepliesPerDay}</span>
            </p>
            <p className="flex justify-between">
              <span>Sync interval</span>
              <span className="text-zinc-300">{form.syncIntervalMinutes} min</span>
            </p>
            <p className="flex justify-between">
              <span>Quiet hours</span>
              <span className="text-zinc-300">
                {form.quietHoursEnabled ? `${form.quietStart}–${form.quietEnd}` : "Off"}
              </span>
            </p>
            <p className="flex justify-between">
              <span>Blocked words</span>
              <span className="text-zinc-300">{parseWords(blockedInput).length}</span>
            </p>
          </div>
        </div>

        <div className="card p-5">
          <h4 className="text-[13.5px] font-semibold text-zinc-200">Automation pipeline</h4>
          <ol className="mt-3.5 space-y-3.5">
            {[
              "Background worker syncs new YouTube comments",
              "AI classifies each comment (7 categories)",
              "Category rules decide skip / queue / auto",
              "AI drafts a reply using your personality",
              mode === "automatic"
                ? "Cap, quiet hours and min-delay gate publishing"
                : "You approve the draft in the Queue tab",
              "Every action is recorded in Activity History",
            ].map((step, i) => (
              <li key={step} className="flex items-start gap-3">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-accent-500/40 bg-accent-500/10 font-mono text-[10px] text-accent-400">
                  {i + 1}
                </span>
                <span className="text-[13px] leading-snug text-zinc-500">{step}</span>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </div>
  );
}
