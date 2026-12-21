"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { KeyRound, RotateCcw, Save, Sparkles, UserRound } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Input, Label, Select, Textarea } from "@/components/ui/field";
import { ToggleRow } from "@/components/ui/switch";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { PERSONALITY_PRESETS } from "@/lib/db/defaults";
import type {
  Personality,
  PersonalityPreset,
  ReplyLength,
} from "@/lib/db/types";

const LANGUAGES = [
  "English",
  "Spanish",
  "Hindi",
  "Portuguese",
  "French",
  "German",
  "Japanese",
  "Korean",
  "Arabic",
  "Indonesian",
];

const EMOJI_OPTIONS: Array<{ value: Personality["emojiPolicy"]; label: string; hint: string }> = [
  { value: "never", label: "Never", hint: "Keep it text-only" },
  { value: "occasional", label: "Occasional", hint: "At most one, when it fits" },
  { value: "frequent", label: "Frequent", hint: "Natural, emoji-forward replies" },
];

const LENGTH_OPTIONS: Array<{ value: ReplyLength; label: string; hint: string }> = [
  { value: "short", label: "Short", hint: "One sentence · ≤120 chars" },
  { value: "medium", label: "Medium", hint: "1–2 sentences · ≤280 chars" },
  { value: "detailed", label: "Detailed", hint: "3–5 sentences · ≤600 chars" },
];

const PRESET_KEYS: Array<PersonalityPreset> = [
  "friendly",
  "funny",
  "professional",
  "casual",
  "custom",
];

function Slider({
  label,
  value,
  onChange,
  leftLabel,
  rightLabel,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  leftLabel: string;
  rightLabel: string;
}) {
  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <Label className="mb-0">{label}</Label>
        <span className="font-mono text-[11.5px] tabular-nums text-accent-400">{value}</span>
      </div>
      <input
        type="range"
        min={0}
        max={100}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="slider"
        style={{ ["--fill" as string]: `${value}%` }}
        aria-label={label}
      />
      <div className="mt-1.5 flex justify-between font-mono text-[10.5px] uppercase tracking-wider text-zinc-600">
        <span>{leftLabel}</span>
        <span>{rightLabel}</span>
      </div>
    </div>
  );
}

interface ChannelOption {
  id: string;
  title: string;
  source: string;
  status: string;
}

export function PersonalityClient({
  personality,
  channels,
  hasKeys,
}: {
  personality: Personality;
  channels: ChannelOption[];
  hasKeys: boolean;
}) {
  const router = useRouter();
  const toast = useToast();

  const [scope, setScope] = useState<string>(""); // "" = account default
  const [form, setForm] = useState<Personality>({ ...personality });
  const [override, setOverride] = useState(false);
  const [loadingScope, setLoadingScope] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  const [sample, setSample] = useState(
    "What mic are you using? The audio quality is insane!"
  );
  const [preview, setPreview] = useState<{
    text: string;
    providerLabel: string;
    model: string;
    scope: string;
  } | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const scopeLabel = scope
    ? (channels.find((c) => c.id === scope)?.title ?? "this channel")
    : "account default";

  function patch(next: Partial<Personality>) {
    setForm((f) => ({ ...f, ...next }));
    setDirty(true);
  }

  /** Manual slider edits leave the preset behind. */
  function patchTone(next: Partial<Personality>) {
    patch({ ...next, preset: "custom" });
  }

  function applyPreset(key: PersonalityPreset) {
    if (key === "custom") {
      patch({ preset: "custom" });
      return;
    }
    const p = PERSONALITY_PRESETS[key];
    patch({
      preset: key,
      warmth: p.warmth,
      humor: p.humor,
      formality: p.formality,
      casualSlang: p.casualSlang,
    });
  }

  async function loadScope(nextScope: string) {
    if (dirty && !window.confirm("Discard unsaved changes and switch profile?")) return;
    setLoadingScope(true);
    try {
      const qs = nextScope ? `?channelId=${encodeURIComponent(nextScope)}` : "";
      const res = await fetch(`/api/personality${qs}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error ?? "Could not load that profile.");
        return;
      }
      setScope(nextScope);
      setForm(data.personality);
      setOverride(Boolean(data.override));
      setDirty(false);
      setPreview(null);
      setPreviewError(null);
    } catch {
      toast.error("Network error — please try again.");
    } finally {
      setLoadingScope(false);
    }
  }

  async function save() {
    setSaving(true);
    try {
      const res = await fetch("/api/personality", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...form, channelId: scope || null }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error ?? "Could not save your personality.");
        return;
      }
      setOverride(Boolean(data.override));
      toast.success(
        scope
          ? `Personality saved for ${scopeLabel} — new drafts for this channel will use it.`
          : "Account personality saved — channels without an override will use it."
      );
      setDirty(false);
      router.refresh();
    } catch {
      toast.error("Network error — please try again.");
    } finally {
      setSaving(false);
    }
  }

  async function resetOverride() {
    if (!scope) return;
    if (!window.confirm(`Reset ${scopeLabel} back to the account default personality?`)) return;
    try {
      const res = await fetch(`/api/personality?channelId=${encodeURIComponent(scope)}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error ?? "Could not reset this profile.");
        return;
      }
      setForm(data.personality);
      setOverride(false);
      setDirty(false);
      setPreview(null);
      toast.success(`${scopeLabel} now uses the account default.`);
      router.refresh();
    } catch {
      toast.error("Network error — please try again.");
    }
  }

  /** REAL AI generation with the current form settings — never saved/sent. */
  async function runPreview() {
    if (!hasKeys) return;
    setPreviewBusy(true);
    setPreviewError(null);
    try {
      const res = await fetch("/api/personality/preview", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: sample, channelId: scope || null }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setPreviewError(data.error ?? "The AI provider rejected the request.");
        return;
      }
      setPreview(data.preview);
    } catch {
      setPreviewError("Network error — please try again.");
    } finally {
      setPreviewBusy(false);
    }
  }

  const toneSummary = (() => {
    const parts: string[] = [];
    parts.push(form.warmth > 65 ? "warm and friendly" : form.warmth > 35 ? "approachable" : "neutral");
    parts.push(form.humor > 65 ? "playful" : form.humor > 35 ? "light-hearted" : "straight-faced");
    parts.push(
      form.formality > 65 ? "polished and professional" : form.formality > 35 ? "casual" : "relaxed and chatty"
    );
    return parts.join(", ");
  })();

  return (
    <div className="grid gap-4 xl:grid-cols-[1.6fr_1fr]">
      {/* ── Left: scope, persona, reply settings ─────────────────────────── */}
      <div className="space-y-4">
        {/* Scope selector */}
        <div className="card p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="flex items-center gap-2 text-[15px] font-semibold text-zinc-100">
                <UserRound size={15} className="text-accent-400" />
                Profile scope
              </h3>
              <p className="mt-0.5 text-[13px] text-zinc-500">
                Settings are saved per channel — channels without their own profile use the
                account default.
              </p>
            </div>
            {override && (
              <Button variant="secondary" size="sm" onClick={() => void resetOverride()}>
                <RotateCcw size={14} />
                Reset to default
              </Button>
            )}
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={loadingScope}
              onClick={() => void loadScope("")}
              className={cn(
                "rounded-lg border px-3.5 py-2 text-[13px] transition",
                scope === ""
                  ? "border-accent-500/50 bg-accent-500/10 text-accent-300"
                  : "border-white/8 bg-white/[0.02] text-zinc-400 hover:border-white/20"
              )}
            >
              All channels (default)
              {scope === "" && dirty && <span className="ml-1.5 text-amber-400">•</span>}
            </button>
            {channels.map((ch) => (
              <button
                key={ch.id}
                type="button"
                disabled={loadingScope}
                onClick={() => void loadScope(ch.id)}
                className={cn(
                  "rounded-lg border px-3.5 py-2 text-[13px] transition",
                  scope === ch.id
                    ? "border-accent-500/50 bg-accent-500/10 text-accent-300"
                    : "border-white/8 bg-white/[0.02] text-zinc-400 hover:border-white/20"
                )}
              >
                {ch.title}
                {scope === ch.id && override && (
                  <Badge tone="blue" className="ml-1.5">
                    override
                  </Badge>
                )}
                {scope === ch.id && dirty && <span className="ml-1.5 text-amber-400">•</span>}
              </button>
            ))}
          </div>
          <p className="mt-3 text-[12px] text-zinc-600">
            Editing: <span className="text-zinc-400">{scopeLabel}</span>
            {scope && !override && " (currently inheriting the account default)"}
          </p>
        </div>

        {/* Persona presets + tone sliders */}
        <div className="card p-5 sm:p-6">
          <div className="mb-5 flex items-center justify-between">
            <div>
              <h3 className="text-[15px] font-semibold text-zinc-100">Personality</h3>
              <p className="mt-0.5 text-[13px] text-zinc-500">
                One-tap personas — fine-tune the sliders afterwards for a custom mix.
              </p>
            </div>
            {dirty && (
              <Badge tone="amber" dot>
                Unsaved changes
              </Badge>
            )}
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {PRESET_KEYS.map((key) => {
              const active = form.preset === key;
              const preset = key === "custom" ? null : PERSONALITY_PRESETS[key];
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => applyPreset(key)}
                  className={cn(
                    "rounded-xl border p-3.5 text-left transition-all duration-150",
                    active
                      ? "border-accent-500/50 bg-accent-500/10"
                      : "border-white/8 bg-white/[0.02] hover:border-white/15"
                  )}
                >
                  <span
                    className={cn(
                      "block text-[13.5px] font-medium capitalize",
                      active ? "text-accent-300" : "text-zinc-300"
                    )}
                  >
                    {preset ? preset.label : "Custom"}
                  </span>
                  <span className="mt-0.5 block text-[11.5px] leading-snug text-zinc-600">
                    {preset ? preset.blurb : "Your own slider mix"}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="mt-6 space-y-6">
            <Slider
              label="Warmth"
              value={form.warmth}
              onChange={(v) => patchTone({ warmth: v })}
              leftLabel="Reserved"
              rightLabel="Warm"
            />
            <Slider
              label="Humor"
              value={form.humor}
              onChange={(v) => patchTone({ humor: v })}
              leftLabel="Serious"
              rightLabel="Witty"
            />
            <Slider
              label="Formality"
              value={form.formality}
              onChange={(v) => patchTone({ formality: v })}
              leftLabel="Casual"
              rightLabel="Formal"
            />
          </div>
        </div>

        {/* Reply settings */}
        <div className="card p-5 sm:p-6">
          <h3 className="text-[15px] font-semibold text-zinc-100">Reply settings</h3>
          <p className="mt-0.5 text-[13px] text-zinc-500">
            Shape every draft: length, emoji, language and variety.
          </p>

          <div className="mt-5 space-y-6">
            <div>
              <Label>Reply length</Label>
              <div className="mt-1.5 grid gap-2 sm:grid-cols-3">
                {LENGTH_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => patch({ replyLength: opt.value })}
                    className={cn(
                      "rounded-xl border p-3.5 text-left transition-all duration-150",
                      form.replyLength === opt.value
                        ? "border-accent-500/50 bg-accent-500/10"
                        : "border-white/8 bg-white/[0.02] hover:border-white/15"
                    )}
                  >
                    <span
                      className={cn(
                        "block text-[13.5px] font-medium",
                        form.replyLength === opt.value ? "text-accent-300" : "text-zinc-300"
                      )}
                    >
                      {opt.label}
                    </span>
                    <span className="mt-0.5 block text-[11.5px] leading-snug text-zinc-600">
                      {opt.hint}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <Label>Emoji usage</Label>
              <div className="mt-1.5 grid gap-2 sm:grid-cols-3">
                {EMOJI_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => patch({ emojiPolicy: opt.value })}
                    className={cn(
                      "rounded-xl border p-3.5 text-left transition-all duration-150",
                      form.emojiPolicy === opt.value
                        ? "border-accent-500/50 bg-accent-500/10"
                        : "border-white/8 bg-white/[0.02] hover:border-white/15"
                    )}
                  >
                    <span
                      className={cn(
                        "block text-[13.5px] font-medium",
                        form.emojiPolicy === opt.value ? "text-accent-300" : "text-zinc-300"
                      )}
                    >
                      {opt.label}
                    </span>
                    <span className="mt-0.5 block text-[11.5px] leading-snug text-zinc-600">
                      {opt.hint}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-white/8 bg-black/30 p-4">
              <ToggleRow
                title="Automatic language detection"
                description="Mirror whatever language the viewer writes in — per comment, per reply."
                checked={form.autoLanguage}
                onChange={(v) => patch({ autoLanguage: v })}
              />
              <div className="mt-1 grid gap-4 sm:grid-cols-2">
                <Field
                  label="Preferred language"
                  htmlFor="p-lang"
                  hint={form.autoLanguage ? "Used only when detection fails" : undefined}
                >
                  <Select
                    id="p-lang"
                    value={form.language}
                    disabled={form.autoLanguage}
                    onChange={(e) => patch({ language: e.target.value })}
                  >
                    {LANGUAGES.map((l) => (
                      <option key={l} value={l}>
                        {l}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Signature sign-off" htmlFor="p-sig" hint="Appended to replies, optional">
                  <Input
                    id="p-sig"
                    placeholder="— Alex"
                    value={form.signature}
                    onChange={(e) => patch({ signature: e.target.value })}
                    maxLength={80}
                  />
                </Field>
              </div>
            </div>

            <div className="divide-y divide-white/[0.06]">
              <ToggleRow
                title="Casual slang"
                description="Let natural internet slang in when it fits — never forced."
                checked={form.casualSlang}
                onChange={(v) => patch({ casualSlang: v })}
              />
              <ToggleRow
                title="Avoid repetitive replies"
                description="Vary openings and wording so viewers never see the same phrasing twice."
                checked={form.avoidRepetitive}
                onChange={(v) => patch({ avoidRepetitive: v })}
              />
            </div>

            <Field
              label="Custom instructions"
              htmlFor="p-instructions"
              hint="Anything the assistant should always or never do"
            >
              <Textarea
                id="p-instructions"
                rows={4}
                value={form.customInstructions}
                onChange={(e) => patch({ customInstructions: e.target.value })}
                maxLength={1000}
                placeholder="Always thank the viewer… Never mention…"
              />
            </Field>

            <div className="flex items-center justify-between gap-4 border-t border-white/8 pt-5">
              <p className="text-[12px] text-zinc-600">
                Last updated {new Date(form.updatedAt).toLocaleString()}
              </p>
              <Button onClick={() => void save()} loading={saving} disabled={!dirty}>
                {!saving && <Save size={15} />}
                Save personality
              </Button>
            </div>
          </div>
        </div>
      </div>

      {/* ── Right: live preview + how it works ───────────────────────────── */}
      <div className="space-y-4">
        <div className="card p-5">
          <p className="flex items-center gap-2 font-mono text-[10.5px] uppercase tracking-[0.16em] text-accent-400">
            <Sparkles size={12} />
            Live reply preview
          </p>
          <p className="mt-3 text-sm leading-relaxed text-zinc-400">
            Replies will sound{" "}
            <span className="font-medium text-zinc-200">{toneSummary}</span>
            {form.replyLength === "short"
              ? ", kept short"
              : form.replyLength === "detailed"
                ? ", in more detail"
                : ""}
            {form.casualSlang ? ", with casual slang" : ""}
            {form.autoLanguage
              ? ", in the viewer's own language"
              : `, in ${form.language}`}
            {form.emojiPolicy === "never"
              ? ", without emojis"
              : form.emojiPolicy === "frequent"
                ? ", with emojis used freely"
                : ", with the occasional emoji"}
            .
          </p>

          <Field label="Sample comment" htmlFor="p-sample" hint="What a viewer might write">
            <Textarea
              id="p-sample"
              rows={3}
              value={sample}
              onChange={(e) => setSample(e.target.value)}
              maxLength={1000}
              placeholder="What mic are you using? The audio is insane!"
            />
          </Field>

          {!hasKeys ? (
            <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-accent-500/25 bg-accent-500/8 p-3.5 text-[12.5px] leading-relaxed text-accent-300">
              <KeyRound size={15} className="mt-0.5 shrink-0" />
              <span>
                No AI key yet — live previews need one.{" "}
                <Link
                  href="/dashboard/api-settings"
                  className="font-medium underline underline-offset-2"
                >
                  Add your key
                </Link>
              </span>
            </div>
          ) : (
            <Button
              className="mt-4 w-full"
              onClick={() => void runPreview()}
              loading={previewBusy}
              disabled={sample.trim().length < 2}
            >
              {!previewBusy && <Sparkles size={15} />}
              Generate preview
            </Button>
          )}

          {previewError && (
            <p className="mt-3 rounded-lg border border-red-500/30 bg-red-500/[0.06] px-3.5 py-2.5 text-[12.5px] leading-relaxed text-red-300">
              {previewError}
            </p>
          )}

          {preview && (
            <div className="mt-4 rounded-xl border border-white/8 bg-black/40 p-4">
              <p className="flex items-center justify-between font-mono text-[10px] uppercase tracking-wider text-zinc-600">
                <span>AI draft</span>
                <span>
                  {preview.providerLabel} · {preview.model}
                </span>
              </p>
              <p className="mt-2 whitespace-pre-wrap text-[13.5px] leading-relaxed text-zinc-300">
                {preview.text}
              </p>
              <p className="mt-3 border-t border-white/8 pt-2.5 text-[11px] text-zinc-600">
                {preview.scope === "channel"
                  ? `Using the ${scopeLabel} profile.`
                  : "Using the account default profile."}{" "}
                Preview only — nothing was saved or posted.
              </p>
            </div>
          )}
        </div>

        <div className="card p-5">
          <h4 className="text-[13.5px] font-semibold text-zinc-200">How it works</h4>
          <ul className="mt-3 space-y-2.5 text-[13px] leading-relaxed text-zinc-500">
            <li className="flex gap-2.5">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent-500/70" />
              Your profile compiles into the system prompt of every generation — manual
              drafts, the background engine, and this preview alike.
            </li>
            <li className="flex gap-2.5">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent-500/70" />
              Safety rules travel with every prompt: no spam, no abusive replies, no
              invented facts — they cannot be switched off.
            </li>
            <li className="flex gap-2.5">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent-500/70" />
              Preview calls the real AI provider with your key but never saves or publishes
              the result.
            </li>
            <li className="flex gap-2.5">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent-500/70" />
              Each channel resolves its own override first, then falls back to the account
              default.
            </li>
          </ul>
        </div>
      </div>
    </div>
  );
}
