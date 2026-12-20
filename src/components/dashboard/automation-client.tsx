"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { KeyRound, Moon, Save, Zap } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Input, Label, Textarea } from "@/components/ui/field";
import { ToggleRow } from "@/components/ui/switch";
import { useToast } from "@/components/ui/toast";
import type { AutomationSettings } from "@/lib/store/types";

function parseWords(value: string): string[] {
  return value
    .split(/[,\n]/)
    .map((w) => w.trim())
    .filter(Boolean);
}

export function AutomationClient({
  automation,
  hasKeys,
}: {
  automation: AutomationSettings;
  hasKeys: boolean;
}) {
  const router = useRouter();
  const toast = useToast();

  const [form, setForm] = useState<AutomationSettings>({ ...automation });
  const [blockedInput, setBlockedInput] = useState(automation.blockedWords.join(", "));
  const [keywordInput, setKeywordInput] = useState(automation.keywords.join(", "));
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  function patch(next: Partial<AutomationSettings>) {
    setForm((f) => ({ ...f, ...next }));
    setDirty(true);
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
      toast.success("Automation settings saved.");
      setDirty(false);
      router.refresh();
    } catch {
      toast.error("Network error — please try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid gap-4 xl:grid-cols-[1.7fr_1fr]">
      <div className="space-y-4">
        {!hasKeys && (
          <div className="flex items-center gap-3 rounded-xl border border-accent-500/25 bg-accent-500/8 px-4 py-3.5 text-[13.5px] text-accent-300">
            <KeyRound size={16} className="shrink-0" />
            <span className="flex-1">
              Auto-reply needs an AI API key to generate replies.
            </span>
            <Link href="/dashboard/api-settings" className="btn btn-secondary h-8 px-3.5 text-[13px]">
              Add key
            </Link>
          </div>
        )}

        <div className="card p-5 sm:p-6">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-[15px] font-semibold text-zinc-100">Reply behaviour</h3>
              <p className="mt-0.5 text-[13px] text-zinc-500">
                Controls how replies move from draft to sent.
              </p>
            </div>
            {form.autoReply ? (
              <Badge tone="red" dot>Auto-reply active</Badge>
            ) : (
              <Badge tone="blue" dot>Review mode</Badge>
            )}
          </div>

          <div className="mt-2 divide-y divide-white/[0.06]">
            <ToggleRow
              title="Review before send"
              description="AI drafts replies, but nothing is sent until you approve it. Strongly recommended."
              checked={form.reviewBeforeSend}
              onChange={(v) => patch({ reviewBeforeSend: v })}
              badge={
                !form.autoReply ? <Badge tone="neutral">default</Badge> : undefined
              }
            />
            <ToggleRow
              title="Auto-reply"
              description="Send AI replies automatically within your caps and quiet hours. Requires an AI key."
              checked={form.autoReply}
              onChange={(v) => patch({ autoReply: v })}
              disabled={!hasKeys}
              badge={
                form.autoReply && !form.reviewBeforeSend ? (
                  <Badge tone="red">full auto</Badge>
                ) : form.autoReply ? (
                  <Badge tone="amber">drafts still reviewed</Badge>
                ) : undefined
              }
            />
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
                value={form.sentimentThreshold}
                onChange={(e) => patch({ sentimentThreshold: Number(e.target.value) })}
                className="slider"
                style={{ ["--fill" as string]: `${form.sentimentThreshold}%` }}
                aria-label="Sentiment threshold"
              />
              <p className="mt-1.5 text-[12px] text-zinc-600">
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
          <Button onClick={save} loading={saving} disabled={!dirty}>
            {!saving && <Save size={15} />}
            Save settings
          </Button>
        </div>
      </div>

      {/* Side panel */}
      <div className="space-y-4">
        <div className="card p-5">
          <p className="flex items-center gap-2 font-mono text-[10.5px] uppercase tracking-[0.16em] text-accent-400">
            <Zap size={12} />
            Current mode
          </p>
          <p className="mt-3 text-lg font-semibold tracking-tight text-white">
            {form.autoReply
              ? form.reviewBeforeSend
                ? "Draft → Review → Send"
                : "Full auto-reply"
              : "Manual review only"}
          </p>
          <p className="mt-1.5 text-[13px] leading-relaxed text-zinc-500">
            {form.autoReply
              ? `Up to ${form.maxRepliesPerDay} replies per day, quiet hours ${form.quietStart}–${form.quietEnd}.`
              : "Every reply is drafted by AI and waits for your approval."}
          </p>
          <div className="mt-4 space-y-2 border-t border-white/8 pt-4 text-[12.5px] text-zinc-500">
            <p className="flex justify-between">
              <span>Daily cap</span>
              <span className="text-zinc-300">{form.maxRepliesPerDay}</span>
            </p>
            <p className="flex justify-between">
              <span>Sentiment gate</span>
              <span className="text-zinc-300">≥ {form.sentimentThreshold}</span>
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
              "Comment arrives and is scored for sentiment",
              "Blocked words and quiet hours are checked",
              "AI drafts a reply using your personality",
              form.reviewBeforeSend ? "You approve the draft" : "Reply is sent automatically",
              "Action is recorded in Activity History",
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
