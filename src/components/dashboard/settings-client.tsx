"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { AlertTriangle, KeyRound, Save, ShieldCheck, Trash2, UserCog } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Input, Label, Select, Textarea } from "@/components/ui/field";
import { ToggleRow } from "@/components/ui/switch";
import { useToast } from "@/components/ui/toast";
import type { NotificationPrefs } from "@/lib/db/types";

const TIMEZONES = [
  "UTC",
  "Asia/Kolkata",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Asia/Shanghai",
  "Australia/Sydney",
  "Europe/London",
  "Europe/Berlin",
  "Europe/Paris",
  "Europe/Madrid",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "America/Sao_Paulo",
];

interface UserPayload {
  id: string;
  name: string;
  email: string;
  bio: string;
  timezone: string;
  createdAt: string;
  notificationPrefs: NotificationPrefs;
}

const PREF_LABELS: Array<{ key: keyof NotificationPrefs; title: string; description: string }> = [
  {
    key: "emailReplies",
    title: "Reply activity",
    description: "Email me when replies are generated or sent on my behalf.",
  },
  {
    key: "emailDigest",
    title: "Weekly digest",
    description: "A weekly summary of comment volume, sentiment and automation activity.",
  },
  {
    key: "mentions",
    title: "Important alerts",
    description: "Security events, failed automations and connection problems.",
  },
  {
    key: "productUpdates",
    title: "Product updates",
    description: "Occasional news about features and improvements. No spam.",
  },
];

export function SettingsClient({ user }: { user: UserPayload }) {
  const router = useRouter();
  const toast = useToast();

  const [profile, setProfile] = useState({
    name: user.name,
    email: user.email,
    timezone: user.timezone,
    bio: user.bio,
  });
  const [profileErrors, setProfileErrors] = useState<Record<string, string>>({});
  const [savingProfile, setSavingProfile] = useState(false);

  const [pw, setPw] = useState({ current: "", next: "", confirm: "" });
  const [pwErrors, setPwErrors] = useState<Record<string, string>>({});
  const [savingPw, setSavingPw] = useState(false);

  const [prefs, setPrefs] = useState<NotificationPrefs>({ ...user.notificationPrefs });
  const [prefsDirty, setPrefsDirty] = useState(false);
  const [savingPrefs, setSavingPrefs] = useState(false);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    const errors: Record<string, string> = {};
    if (profile.name.trim().length < 2) errors.name = "Enter at least 2 characters.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(profile.email.trim()))
      errors.email = "Enter a valid email address.";
    setProfileErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setSavingProfile(true);
    try {
      const res = await fetch("/api/account", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(profile),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setProfileErrors(data.fields ?? {});
        toast.error(data.error ?? "Could not save your profile.");
        return;
      }
      toast.success("Profile updated.");
      router.refresh();
    } catch {
      toast.error("Network error — please try again.");
    } finally {
      setSavingProfile(false);
    }
  }

  async function savePassword(e: React.FormEvent) {
    e.preventDefault();
    const errors: Record<string, string> = {};
    if (!pw.current) errors.current = "Enter your current password.";
    if (pw.next.length < 8) errors.next = "Use at least 8 characters.";
    else if (!/[a-zA-Z]/.test(pw.next) || !/[0-9]/.test(pw.next))
      errors.next = "Include at least one letter and one number.";
    if (pw.next !== pw.confirm) errors.confirm = "Passwords do not match.";
    setPwErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setSavingPw(true);
    try {
      const res = await fetch("/api/account", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ currentPassword: pw.current, newPassword: pw.next }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setPwErrors(data.fields ?? {});
        toast.error(data.error ?? "Could not change your password.");
        return;
      }
      toast.success("Password changed.");
      setPw({ current: "", next: "", confirm: "" });
    } catch {
      toast.error("Network error — please try again.");
    } finally {
      setSavingPw(false);
    }
  }

  async function savePrefs() {
    setSavingPrefs(true);
    try {
      const res = await fetch("/api/account", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ notificationPrefs: prefs }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        toast.error(data.error ?? "Could not save preferences.");
        return;
      }
      toast.success("Notification preferences saved.");
      setPrefsDirty(false);
      router.refresh();
    } catch {
      toast.error("Network error — please try again.");
    } finally {
      setSavingPrefs(false);
    }
  }

  async function deleteAccount() {
    if (!deletePassword) {
      setDeleteError("Enter your password to confirm.");
      return;
    }
    setDeleting(true);
    setDeleteError(null);
    try {
      const res = await fetch("/api/account", {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password: deletePassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setDeleteError(data.fields?.password ?? data.error ?? "Could not delete the account.");
        return;
      }
      toast.success("Account deleted. Redirecting…");
      window.location.href = "/";
    } catch {
      setDeleteError("Network error — please try again.");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="grid gap-4 xl:grid-cols-2">
      {/* Profile */}
      <section className="card p-5 sm:p-6">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/[0.05] text-zinc-400">
            <UserCog size={17} />
          </span>
          <div>
            <h3 className="text-[15px] font-semibold text-zinc-100">Profile</h3>
            <p className="text-[13px] text-zinc-500">
              Member since {new Date(user.createdAt).toLocaleDateString()}
            </p>
          </div>
        </div>

        <form onSubmit={saveProfile} className="mt-5 space-y-4">
          <Field label="Full name" htmlFor="s-name" error={profileErrors.name}>
            <Input
              id="s-name"
              value={profile.name}
              onChange={(e) => setProfile({ ...profile, name: e.target.value })}
            />
          </Field>
          <Field label="Email" htmlFor="s-email" error={profileErrors.email}>
            <Input
              id="s-email"
              type="email"
              value={profile.email}
              onChange={(e) => setProfile({ ...profile, email: e.target.value })}
            />
          </Field>
          <Field label="Timezone" htmlFor="s-tz" hint="Used for quiet hours and digests">
            <Select
              id="s-tz"
              value={profile.timezone}
              onChange={(e) => setProfile({ ...profile, timezone: e.target.value })}
            >
              {TIMEZONES.map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Bio" htmlFor="s-bio" hint={`${profile.bio.length}/400`}>
            <Textarea
              id="s-bio"
              rows={3}
              maxLength={400}
              value={profile.bio}
              onChange={(e) => setProfile({ ...profile, bio: e.target.value })}
              placeholder="Tell us about your channels…"
            />
          </Field>
          <div className="flex justify-end">
            <Button type="submit" loading={savingProfile}>
              {!savingProfile && <Save size={15} />}
              Save profile
            </Button>
          </div>
        </form>
      </section>

      <div className="space-y-4">
        {/* Password */}
        <section className="card p-5 sm:p-6">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/[0.05] text-zinc-400">
              <KeyRound size={17} />
            </span>
            <div>
              <h3 className="text-[15px] font-semibold text-zinc-100">Password</h3>
              <p className="text-[13px] text-zinc-500">Managed by Supabase Auth — never stored in this app</p>
            </div>
          </div>

          <form onSubmit={savePassword} className="mt-5 space-y-4">
            <Field label="Current password" htmlFor="s-cur" error={pwErrors.current}>
              <Input
                id="s-cur"
                type="password"
                autoComplete="current-password"
                value={pw.current}
                onChange={(e) => setPw({ ...pw, current: e.target.value })}
              />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="New password" htmlFor="s-new" error={pwErrors.next}>
                <Input
                  id="s-new"
                  type="password"
                  autoComplete="new-password"
                  value={pw.next}
                  onChange={(e) => setPw({ ...pw, next: e.target.value })}
                />
              </Field>
              <Field label="Confirm" htmlFor="s-conf" error={pwErrors.confirm}>
                <Input
                  id="s-conf"
                  type="password"
                  autoComplete="new-password"
                  value={pw.confirm}
                  onChange={(e) => setPw({ ...pw, confirm: e.target.value })}
                />
              </Field>
            </div>
            <div className="flex justify-end">
              <Button type="submit" loading={savingPw}>
                {!savingPw && <ShieldCheck size={15} />}
                Change password
              </Button>
            </div>
          </form>
        </section>

        {/* Preferences */}
        <section className="card p-5 sm:p-6">
          <div className="flex items-center justify-between">
            <h3 className="text-[15px] font-semibold text-zinc-100">Notifications</h3>
            {prefsDirty && <Badge tone="amber" dot>Unsaved</Badge>}
          </div>
          <div className="mt-1 divide-y divide-white/[0.06]">
            {PREF_LABELS.map((pref) => (
              <ToggleRow
                key={pref.key}
                title={pref.title}
                description={pref.description}
                checked={prefs[pref.key]}
                onChange={(v) => {
                  setPrefs({ ...prefs, [pref.key]: v });
                  setPrefsDirty(true);
                }}
              />
            ))}
          </div>
          <div className="mt-4 flex justify-end">
            <Button onClick={savePrefs} loading={savingPrefs} disabled={!prefsDirty} size="sm">
              {!savingPrefs && <Save size={14} />}
              Save preferences
            </Button>
          </div>
        </section>
      </div>

      {/* Danger zone */}
      <section className="card border-accent-500/25 p-5 sm:p-6 xl:col-span-2">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent-500/10 text-accent-400">
            <AlertTriangle size={17} />
          </span>
          <div>
            <h3 className="text-[15px] font-semibold text-zinc-100">Danger zone</h3>
            <p className="text-[13px] text-zinc-500">
              Permanently delete your account and all associated data.
            </p>
          </div>
        </div>

        <div className="mt-5 rounded-xl border border-white/8 bg-black/30 p-4">
          <p className="text-[13.5px] leading-relaxed text-zinc-400">
            Deleting removes your profile, channels, AI keys, comments, activity history and
            notifications. This cannot be undone.
          </p>

          {!deleteOpen ? (
            <div className="mt-4">
              <Button variant="danger" size="sm" onClick={() => setDeleteOpen(true)}>
                <Trash2 size={14} />
                Delete account
              </Button>
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              <Field label="Confirm with your password" htmlFor="del-pw" error={deleteError ?? undefined}>
                <Input
                  id="del-pw"
                  type="password"
                  autoComplete="current-password"
                  value={deletePassword}
                  onChange={(e) => setDeletePassword(e.target.value)}
                  placeholder="••••••••"
                />
              </Field>
              <div className="flex gap-2.5">
                <Button
                  variant="danger"
                  size="sm"
                  onClick={deleteAccount}
                  loading={deleting}
                  disabled={!deletePassword}
                >
                  {!deleting && <Trash2 size={14} />}
                  Permanently delete
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setDeleteOpen(false);
                    setDeleteError(null);
                    setDeletePassword("");
                  }}
                >
                  Keep my account
                </Button>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
