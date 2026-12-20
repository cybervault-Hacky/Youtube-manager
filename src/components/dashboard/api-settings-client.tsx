"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ExternalLink, KeyRound, Plus, ShieldCheck, Sparkles, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Input, Label, Select } from "@/components/ui/field";
import { EmptyState } from "@/components/ui/feedback";
import { Modal } from "@/components/ui/interactive";
import { useToast } from "@/components/ui/toast";
import { PROVIDERS } from "@/lib/ai/providers";
import { cn, timeAgo } from "@/lib/utils";
import type { AiKey, ProviderId } from "@/lib/store/types";

type SafeKey = Omit<AiKey, "encrypted">;

const CONSOLE_URLS: Record<ProviderId, { label: string; url: string }> = {
  openai: { label: "platform.openai.com/api-keys", url: "https://platform.openai.com/api-keys" },
  anthropic: { label: "console.anthropic.com", url: "https://console.anthropic.com/settings/keys" },
  google: { label: "aistudio.google.com/apikey", url: "https://aistudio.google.com/apikey" },
};

export function ApiSettingsClient({ keys }: { keys: SafeKey[] }) {
  const router = useRouter();
  const toast = useToast();

  const [open, setOpen] = useState(false);
  const [provider, setProvider] = useState<ProviderId>("openai");
  const [model, setModel] = useState(PROVIDERS.openai.defaultModel);
  const [label, setLabel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  function chooseProvider(p: ProviderId) {
    setProvider(p);
    setModel(PROVIDERS[p].defaultModel);
  }

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const nextErrors: Record<string, string> = {};
    if (apiKey.trim().length < 12) nextErrors.apiKey = "That key looks too short.";
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setSaving(true);
    try {
      const res = await fetch("/api/ai-keys", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ provider, apiKey: apiKey.trim(), label: label.trim(), model }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrors(data.fields ?? {});
        toast.error(data.error ?? "Could not save the key.");
        return;
      }
      toast.success(`${PROVIDERS[provider].label} key saved and encrypted.`);
      setOpen(false);
      setApiKey("");
      setLabel("");
      router.refresh();
    } catch {
      toast.error("Network error — please try again.");
    } finally {
      setSaving(false);
    }
  }

  async function remove(key: SafeKey) {
    try {
      const res = await fetch(`/api/ai-keys/${key.id}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        toast.error(data.error ?? "Could not remove the key.");
        return;
      }
      toast.success(`${key.label} removed.`);
      setDeletingId(null);
      router.refresh();
    } catch {
      toast.error("Network error — please try again.");
    }
  }

  return (
    <div className="space-y-4">
      {/* Info band */}
      <div className="card flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-ok-400/10 text-ok-400">
          <ShieldCheck size={20} />
        </div>
        <div className="flex-1">
          <h3 className="text-[14.5px] font-semibold text-zinc-100">
            Keys are encrypted at rest with AES-256-GCM
          </h3>
          <p className="mt-1 text-[13px] leading-relaxed text-zinc-500">
            Stored encrypted in your workspace database, decrypted only in-memory when a
            draft is generated, and masked everywhere they are displayed. Prompts go
            directly from our server to your chosen provider.
          </p>
        </div>
        <Button onClick={() => setOpen(true)} className="shrink-0">
          <Plus size={15} />
          Add API key
        </Button>
      </div>

      {/* Key list */}
      {keys.length > 0 ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {keys.map((key) => (
            <div key={key.id} className="card relative overflow-hidden p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-accent-400">
                  <KeyRound size={17} />
                </div>
                <Badge tone={key.provider === "openai" ? "green" : key.provider === "anthropic" ? "purple" : "blue"}>
                  {PROVIDERS[key.provider].label}
                </Badge>
              </div>
              <h4 className="mt-3.5 truncate text-[15px] font-semibold text-zinc-100">
                {key.label}
              </h4>
              <p className="mt-1 font-mono text-[12.5px] text-zinc-500">{key.masked}</p>
              <div className="mt-3 space-y-1.5 border-t border-white/8 pt-3 text-[12px] text-zinc-600">
                <p className="flex justify-between gap-3">
                  <span>Default model</span>
                  <span className="truncate font-mono text-zinc-400">{key.model}</span>
                </p>
                <p className="flex justify-between gap-3">
                  <span>Added</span>
                  <span>{timeAgo(key.createdAt)}</span>
                </p>
                <p className="flex justify-between gap-3">
                  <span>Last used</span>
                  <span>{key.lastUsedAt ? timeAgo(key.lastUsedAt) : "never"}</span>
                </p>
              </div>
              <div className="mt-4">
                {deletingId === key.id ? (
                  <div className="flex gap-2">
                    <Button variant="danger" size="sm" className="flex-1" onClick={() => remove(key)}>
                      Confirm remove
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
                    onClick={() => setDeletingId(key.id)}
                  >
                    <Trash2 size={14} />
                    Remove key
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <EmptyState
          icon={<Sparkles size={22} />}
          title="No AI keys yet"
          description="Add one key to start generating reply drafts. You can add several and switch between them."
          action={
            <Button size="sm" onClick={() => setOpen(true)}>
              <Plus size={14} />
              Add your first key
            </Button>
          }
        />
      )}

      {/* Provider guide */}
      <div className="card p-5 sm:p-6">
        <h3 className="text-[15px] font-semibold text-zinc-100">Where to get a key</h3>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          {(Object.keys(PROVIDERS) as ProviderId[]).map((p) => (
            <a
              key={p}
              href={CONSOLE_URLS[p].url}
              target="_blank"
              rel="noopener noreferrer"
              className="group rounded-xl border border-white/8 bg-white/[0.02] p-4 transition hover:border-white/15 hover:bg-white/[0.04]"
            >
              <div className="flex items-center justify-between">
                <span className="text-[13.5px] font-semibold text-zinc-200">
                  {PROVIDERS[p].label}
                </span>
                <ExternalLink
                  size={13}
                  className="text-zinc-600 transition group-hover:text-accent-400"
                />
              </div>
              <p className="mt-1 font-mono text-[11.5px] text-zinc-600">{CONSOLE_URLS[p].label}</p>
              <p className="mt-2 text-[12px] text-zinc-500">
                Default model: <span className="font-mono text-zinc-400">{PROVIDERS[p].defaultModel}</span>
              </p>
            </a>
          ))}
        </div>
        <p className="mt-4 text-[12.5px] leading-relaxed text-zinc-600">
          Your provider billing is separate from your AI YouTube Manager plan — you only pay
          your provider for the tokens you use.{" "}
          <Link href="/pricing" className="text-zinc-500 underline-offset-2 hover:text-zinc-300 hover:underline">
            Platform plans
          </Link>{" "}
          cover channels and automation.
        </p>
      </div>

      {/* Add modal */}
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Add an AI API key"
        description="The key is encrypted immediately and only decrypted in-memory during generation."
      >
        <form onSubmit={add} className="space-y-4">
          <div>
            <Label>Provider</Label>
            <div className="mt-1.5 grid grid-cols-3 gap-2">
              {(Object.keys(PROVIDERS) as ProviderId[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => chooseProvider(p)}
                  className={cn(
                    "rounded-lg border px-2 py-2.5 text-[13px] font-medium transition-all",
                    provider === p
                      ? "border-accent-500/50 bg-accent-500/10 text-accent-300"
                      : "border-white/8 bg-white/[0.02] text-zinc-400 hover:border-white/15"
                  )}
                >
                  {PROVIDERS[p].label}
                </button>
              ))}
            </div>
          </div>

          <Field label="Model" htmlFor="k-model" hint="Used when generating drafts">
            <Select
              id="k-model"
              value={model}
              onChange={(e) => setModel(e.target.value)}
            >
              {PROVIDERS[provider].models.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Label (optional)" htmlFor="k-label">
            <Input
              id="k-label"
              placeholder={`${PROVIDERS[provider].label} — main key`}
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              maxLength={60}
            />
          </Field>

          <Field label="API key" htmlFor="k-key" error={errors.apiKey}>
            <Input
              id="k-key"
              type="password"
              autoComplete="off"
              spellCheck={false}
              placeholder={PROVIDERS[provider].keyHint}
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              className="font-mono"
            />
          </Field>

          <div className="flex items-start gap-2.5 rounded-lg border border-white/8 bg-black/30 p-3 text-[12px] leading-relaxed text-zinc-500">
            <ShieldCheck size={14} className="mt-0.5 shrink-0 text-ok-400" />
            Stored AES-256-GCM encrypted · masked after saving · deletable at any time
          </div>

          <div className="flex justify-end gap-2.5">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={saving}>
              {!saving && <KeyRound size={15} />}
              Save key
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
