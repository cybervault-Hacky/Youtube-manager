"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  ExternalLink,
  KeyRound,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  PlugZap,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Input, Label, Select } from "@/components/ui/field";
import { EmptyState } from "@/components/ui/feedback";
import { Modal } from "@/components/ui/interactive";
import { useToast } from "@/components/ui/toast";
import { PROVIDERS } from "@/lib/ai/providers";
import { cn, timeAgo } from "@/lib/utils";
import type { AiKey, ProviderId } from "@/lib/db/types";

type SafeKey = Omit<AiKey, "encrypted">;

const CONSOLE_URLS: Record<ProviderId, { label: string; url: string }> = {
  openai: { label: "platform.openai.com/api-keys", url: PROVIDERS.openai.keyUrl },
  anthropic: { label: "console.anthropic.com/settings/keys", url: PROVIDERS.anthropic.keyUrl },
  google: { label: "aistudio.google.com/app/apikey", url: PROVIDERS.google.keyUrl },
};

function StatusBadge({ k }: { k: SafeKey }) {
  if (k.status === "ok") return <Badge tone="green" dot>Connected</Badge>;
  if (k.status === "error") return <Badge tone="red" dot>Failed</Badge>;
  return <Badge tone="neutral">Not tested</Badge>;
}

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
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testingNew, setTestingNew] = useState(false);
  const [newTestResult, setNewTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  // Change-key flow
  const [editKey, setEditKey] = useState<SafeKey | null>(null);
  const [editApiKey, setEditApiKey] = useState("");
  const [editModel, setEditModel] = useState("");
  const [editLabel, setEditLabel] = useState("");
  const [editErrors, setEditErrors] = useState<Record<string, string>>({});
  const [savingEdit, setSavingEdit] = useState(false);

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

  /** Test a just-entered key server-side without persisting it. */
  async function testNewKey() {
    if (apiKey.trim().length < 12) {
      setErrors((current) => ({ ...current, apiKey: "Enter a valid API key first." }));
      return;
    }
    setTestingNew(true);
    setNewTestResult(null);
    try {
      const res = await fetch("/api/ai-keys/test-connection", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ provider, apiKey: apiKey.trim(), model }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const message = data.error ?? "Could not test the connection.";
        setNewTestResult({ ok: false, message });
        toast.error(message);
        return;
      }
      setNewTestResult({ ok: data.ok, message: data.message });
      if (data.ok) toast.success(data.message ?? "Connection successful.");
      else toast.error(data.message ?? "Connection test failed.");
    } catch {
      const message = "Network error — please try again.";
      setNewTestResult({ ok: false, message });
      toast.error(message);
    } finally {
      setTestingNew(false);
    }
  }

  /** Server-side connection test — result is safe text, never the key. */
  async function test(key: SafeKey) {
    setTestingId(key.id);
    try {
      const res = await fetch(`/api/ai-keys/${key.id}/test`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error ?? "Could not run the connection test.");
        return;
      }
      if (data.ok) toast.success(data.message ?? "Connection successful.");
      else toast.error(data.message ?? "Connection test failed.");
      router.refresh();
    } catch {
      toast.error("Network error — please try again.");
    } finally {
      setTestingId(null);
    }
  }

  function openEdit(key: SafeKey) {
    setEditKey(key);
    setEditApiKey("");
    setEditModel(key.model);
    setEditLabel(key.label);
    setEditErrors({});
  }

  async function saveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editKey) return;
    const nextErrors: Record<string, string> = {};
    if (editApiKey && editApiKey.trim().length < 12)
      nextErrors.apiKey = "That key looks too short.";
    if (!editApiKey && editModel === editKey.model && editLabel === editKey.label) {
      nextErrors.apiKey = "Enter a new key, or change the model/label.";
    }
    setEditErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setSavingEdit(true);
    try {
      const body: Record<string, string> = { model: editModel, label: editLabel.trim() };
      if (editApiKey.trim()) body.apiKey = editApiKey.trim();
      const res = await fetch(`/api/ai-keys/${editKey.id}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setEditErrors(data.fields ?? {});
        toast.error(data.error ?? "Could not update the key.");
        return;
      }
      toast.success(editApiKey.trim() ? "Key updated and encrypted." : "Key settings updated.");
      setEditKey(null);
      setEditApiKey("");
      router.refresh();
    } catch {
      toast.error("Network error — please try again.");
    } finally {
      setSavingEdit(false);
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
            Stored encrypted in your workspace database, decrypted only in-memory on our
            server when a draft is generated or tested, and masked everywhere they are
            displayed. Keys never appear in URLs, logs or browser JavaScript.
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
                <div className="flex flex-wrap items-center justify-end gap-1.5">
                  <Badge tone={key.provider === "openai" ? "green" : key.provider === "anthropic" ? "purple" : "blue"}>
                    {PROVIDERS[key.provider].label}
                  </Badge>
                  <StatusBadge k={key} />
                </div>
              </div>
              <h4 className="mt-3.5 truncate text-[15px] font-semibold text-zinc-100">
                {key.label}
              </h4>
              <p className="mt-1 font-mono text-[12.5px] text-zinc-500">{key.masked}</p>
              <div className="mt-3 space-y-1.5 border-t border-white/8 pt-3 text-[12px] text-zinc-600">
                <p className="flex justify-between gap-3">
                  <span>Model</span>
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
                <p className="flex justify-between gap-3">
                  <span>Connection</span>
                  <span className="text-right text-zinc-400">
                    {key.lastTestAt ? timeAgo(key.lastTestAt) : "never tested"}
                  </span>
                </p>
              </div>

              {key.status === "error" && key.lastError && (
                <p className="mt-2.5 rounded-lg border border-accent-500/25 bg-accent-500/8 px-3 py-2 text-[12px] leading-relaxed text-accent-300">
                  {key.lastError}
                </p>
              )}
              {key.status === "ok" && (
                <p className="mt-2.5 rounded-lg border border-ok-400/25 bg-ok-400/8 px-3 py-2 text-[12px] text-ok-400">
                  Connection verified with {PROVIDERS[key.provider].label}.
                </p>
              )}

              <div className="mt-4 grid grid-cols-2 gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => test(key)}
                  loading={testingId === key.id}
                >
                  {testingId !== key.id && <PlugZap size={14} />}
                  Test
                </Button>
                <Button size="sm" variant="secondary" onClick={() => openEdit(key)}>
                  <Pencil size={14} />
                  Change
                </Button>
              </div>
              <div className="mt-2">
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
          description="Add one key to start generating reply drafts. Save it, run a connection test, and pick your model."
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
              href={PROVIDERS[p].keyUrl}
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
              <p className="mt-2 text-[12px] leading-relaxed text-zinc-500">{PROVIDERS[p].availability}</p>
            </a>
          ))}
        </div>
        <p className="mt-4 text-[12.5px] leading-relaxed text-zinc-600">
          Keys are supplied by you and used with your own provider account. Provider pricing,
          billing, model access and limits are determined by each provider.
        </p>
      </div>

      {/* Add modal */}
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Add an AI API key"
        description="The key is encrypted immediately and only decrypted in-memory during generation or testing."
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

          <Field label="Model" htmlFor="k-model" hint="Supported models for the selected provider">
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
          {errors.model && <p className="field-error">{errors.model}</p>}
          {newTestResult && (
            <p className={cn("rounded-lg border px-3 py-2 text-[12px]", newTestResult.ok
              ? "border-ok-400/25 bg-ok-400/8 text-ok-400"
              : "border-accent-500/25 bg-accent-500/8 text-accent-300")}>
              {newTestResult.message}
            </p>
          )}

          <div className="flex items-start gap-2.5 rounded-lg border border-white/8 bg-black/30 p-3 text-[12px] leading-relaxed text-zinc-500">
            <ShieldCheck size={14} className="mt-0.5 shrink-0 text-ok-400" />
            Stored AES-256-GCM encrypted · masked after saving · testable before first use · deletable at any time
          </div>

          <div className="flex justify-end gap-2.5">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="button" variant="secondary" loading={testingNew} onClick={testNewKey}>
              {!testingNew && <PlugZap size={15} />}
              Test connection
            </Button>
            <Button type="submit" loading={saving}>
              {!saving && <KeyRound size={15} />}
              Save key
            </Button>
          </div>
        </form>
      </Modal>

      {/* Change key modal */}
      <Modal
        open={editKey !== null}
        onClose={() => setEditKey(null)}
        title="Change key"
        description={
          editKey
            ? `${PROVIDERS[editKey.provider].label} · ${editKey.masked} — paste a new secret to rotate it, or just switch the model.`
            : ""
        }
      >
        {editKey && (
          <form onSubmit={saveEdit} className="space-y-4">
            <Field label="Model" htmlFor="e-model" hint="Supported models for this provider">
              <Select
                id="e-model"
                value={editModel}
                onChange={(e) => setEditModel(e.target.value)}
              >
                {PROVIDERS[editKey.provider].models.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </Select>
            </Field>
            {editErrors.model && <p className="field-error">{editErrors.model}</p>}

            <Field label="Label" htmlFor="e-label" error={editErrors.label}>
              <Input
                id="e-label"
                value={editLabel}
                onChange={(e) => setEditLabel(e.target.value)}
                maxLength={60}
              />
            </Field>

            <Field
              label="New API key"
              htmlFor="e-key"
              hint="Leave blank to keep the current key"
              error={editErrors.apiKey}
            >
              <Input
                id="e-key"
                type="password"
                autoComplete="off"
                spellCheck={false}
                placeholder={PROVIDERS[editKey.provider].keyHint}
                value={editApiKey}
                onChange={(e) => setEditApiKey(e.target.value)}
                className="font-mono"
              />
            </Field>

            <div className="flex items-start gap-2.5 rounded-lg border border-white/8 bg-black/30 p-3 text-[12px] leading-relaxed text-zinc-500">
              <RefreshCw size={14} className="mt-0.5 shrink-0 text-accent-400" />
              Rotating the secret re-encrypts immediately and resets the connection status to
              “Not tested”.
            </div>

            <div className="flex justify-end gap-2.5">
              <Button type="button" variant="secondary" onClick={() => setEditKey(null)}>
                Cancel
              </Button>
              <Button type="submit" loading={savingEdit}>
                {!savingEdit && <KeyRound size={15} />}
                Save changes
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
