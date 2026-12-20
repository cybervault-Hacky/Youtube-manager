"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { KeyRound, Save, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Input, Label, Select, Textarea } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import type { Personality } from "@/lib/store/types";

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

export function PersonalityClient({
  personality,
  hasKeys,
}: {
  personality: Personality;
  hasKeys: boolean;
}) {
  const router = useRouter();
  const toast = useToast();

  const [form, setForm] = useState<Personality>({ ...personality });
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  function patch(next: Partial<Personality>) {
    setForm((f) => ({ ...f, ...next }));
    setDirty(true);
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

  async function save() {
    setSaving(true);
    try {
      const res = await fetch("/api/personality", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(form),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error ?? "Could not save your personality.");
        return;
      }
      toast.success("Personality saved — new drafts will use it.");
      setDirty(false);
      router.refresh();
    } catch {
      toast.error("Network error — please try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid gap-4 xl:grid-cols-[1.6fr_1fr]">
      <div className="card p-5 sm:p-6">
        <div className="mb-5 flex items-center justify-between">
          <div>
            <h3 className="text-[15px] font-semibold text-zinc-100">Tone profile</h3>
            <p className="mt-0.5 text-[13px] text-zinc-500">
              Applied to every AI draft you generate.
            </p>
          </div>
          {dirty && <Badge tone="amber" dot>Unsaved changes</Badge>}
        </div>

        <div className="space-y-6">
          <Slider
            label="Warmth"
            value={form.warmth}
            onChange={(v) => patch({ warmth: v })}
            leftLabel="Reserved"
            rightLabel="Warm"
          />
          <Slider
            label="Humor"
            value={form.humor}
            onChange={(v) => patch({ humor: v })}
            leftLabel="Serious"
            rightLabel="Witty"
          />
          <Slider
            label="Formality"
            value={form.formality}
            onChange={(v) => patch({ formality: v })}
            leftLabel="Casual"
            rightLabel="Formal"
          />

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Reply language" htmlFor="p-lang">
              <Select
                id="p-lang"
                value={form.language}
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

          <div>
            <Label>Emoji policy</Label>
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
            <Button onClick={save} loading={saving} disabled={!dirty}>
              {!saving && <Save size={15} />}
              Save personality
            </Button>
          </div>
        </div>
      </div>

      {/* Preview */}
      <div className="space-y-4">
        <div className="card p-5">
          <p className="flex items-center gap-2 font-mono text-[10.5px] uppercase tracking-[0.16em] text-accent-400">
            <Sparkles size={12} />
            Live preview
          </p>
          <p className="mt-3 text-sm leading-relaxed text-zinc-400">
            Replies will sound{" "}
            <span className="font-medium text-zinc-200">{toneSummary}</span>
            {form.emojiPolicy === "never"
              ? ", without emojis"
              : form.emojiPolicy === "frequent"
                ? ", with emojis used freely"
                : ", with the occasional emoji"}
            , written in <span className="text-zinc-200">{form.language}</span>.
          </p>

          <div className="mt-4 rounded-xl border border-white/8 bg-black/40 p-4">
            <p className="font-mono text-[10px] uppercase tracking-wider text-zinc-600">
              Example draft
            </p>
            <p className="mt-2 text-[13.5px] leading-relaxed text-zinc-300">
              {form.warmth > 55
                ? "Ah this made my day — thank you for watching and for the kind words! 🙌"
                : "Thanks for watching, appreciate the comment."}
              {form.humor > 60 && form.emojiPolicy !== "never"
                ? " Definitely not me rewatching my own video at 2x speed 😄"
                : form.humor > 60
                  ? " Definitely not me rewatching my own video at 2x speed."
                  : ""}
              {form.signature ? ` ${form.signature}` : ""}
            </p>
          </div>

          {!hasKeys && (
            <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-accent-500/25 bg-accent-500/8 p-3.5 text-[12.5px] leading-relaxed text-accent-300">
              <KeyRound size={15} className="mt-0.5 shrink-0" />
              <span>
                No AI key yet — drafts can't be generated until you add one.{" "}
                <Link
                  href="/dashboard/api-settings"
                  className="font-medium underline underline-offset-2"
                >
                  Add your key
                </Link>
              </span>
            </div>
          )}
        </div>

        <div className="card p-5">
          <h4 className="text-[13.5px] font-semibold text-zinc-200">How it works</h4>
          <ul className="mt-3 space-y-2.5 text-[13px] leading-relaxed text-zinc-500">
            <li className="flex gap-2.5">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent-500/70" />
              Your profile is compiled into the system prompt of every generation request.
            </li>
            <li className="flex gap-2.5">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent-500/70" />
              The video title and comment text are added as context.
            </li>
            <li className="flex gap-2.5">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent-500/70" />
              You always review and edit the draft before anything is sent.
            </li>
          </ul>
        </div>
      </div>
    </div>
  );
}
