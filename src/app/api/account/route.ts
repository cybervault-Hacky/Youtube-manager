import { NextResponse } from "next/server";
import { notify, recordActivity } from "@/lib/db/activity";
import { getAuthUser, requireApiUser, isUser } from "@/lib/auth/session";
import {
  deleteChannel,
  getAutomation,
  getPersonality,
  listActivity,
  listAiKeys,
  listChannels,
  listComments,
  listNotifications,
  updateProfile,
} from "@/lib/db/queries";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { handleApiError, readJson } from "@/lib/api";
import type { User } from "@/lib/db/types";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function serialize(user: User) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    bio: user.bio,
    timezone: user.timezone,
    notificationPrefs: user.notificationPrefs,
    createdAt: user.createdAt,
  };
}

export async function GET(): Promise<NextResponse> {
  try {
    const user = await requireApiUser();
    if (!isUser(user)) return user;
    return NextResponse.json({ user: serialize(user) });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PUT(req: Request): Promise<NextResponse> {
  try {
    const user = await requireApiUser();
    if (!isUser(user)) return user;

    const body = await readJson<{
      name?: string;
      email?: string;
      bio?: string;
      timezone?: string;
      currentPassword?: string;
      newPassword?: string;
      notificationPrefs?: User["notificationPrefs"];
    }>(req);

    const fields: Record<string, string> = {};
    const patch: Parameters<typeof updateProfile>[1] = {};

    if (body.name !== undefined) {
      const name = body.name.trim();
      if (name.length < 2 || name.length > 80) fields.name = "Name must be 2–80 characters.";
      else patch.name = name;
    }

    if (body.email !== undefined && body.email.trim().toLowerCase() !== user.email) {
      const email = body.email.trim().toLowerCase();
      if (!EMAIL_RE.test(email)) fields.email = "Enter a valid email address.";
      else patch.email = email;
    }

    if (body.bio !== undefined) {
      if (body.bio.length > 500) fields.bio = "Bio must be 500 characters or fewer.";
      else patch.bio = body.bio;
    }

    if (body.timezone !== undefined) {
      if (body.timezone.length > 64) fields.timezone = "Timezone name is too long.";
      else patch.timezone = body.timezone;
    }

    if (body.notificationPrefs !== undefined) {
      const p = body.notificationPrefs;
      if (
        typeof p !== "object" ||
        typeof p.emailReplies !== "boolean" ||
        typeof p.emailDigest !== "boolean" ||
        typeof p.mentions !== "boolean" ||
        typeof p.productUpdates !== "boolean"
      ) {
        return NextResponse.json(
          { error: "Invalid notification preferences." },
          { status: 400 }
        );
      }
      patch.notificationPrefs = {
        emailReplies: p.emailReplies,
        emailDigest: p.emailDigest,
        mentions: p.mentions,
        productUpdates: p.productUpdates,
      };
    }

    if (Object.keys(fields).length > 0) {
      return NextResponse.json(
        { error: "Please fix the highlighted fields.", fields },
        { status: 400 }
      );
    }

    // Password change requires the current password (verified by Supabase Auth).
    if (body.newPassword !== undefined) {
      if (!isSupabaseConfigured()) {
        return NextResponse.json(
          { error: "Supabase is not configured." },
          { status: 503 }
        );
      }
      const supabase = await createClient();
      if (!supabase) {
        return NextResponse.json({ error: "Supabase is not configured." }, { status: 503 });
      }
      if (!body.currentPassword) {
        return NextResponse.json(
          { error: "Enter your current password.", fields: { currentPassword: "Required." } },
          { status: 400 }
        );
      }
      if (body.newPassword.length < 8 || !/[a-zA-Z]/.test(body.newPassword) || !/[0-9]/.test(body.newPassword)) {
        return NextResponse.json(
          {
            error: "New password is too weak.",
            fields: { newPassword: "Use 8+ characters with a letter and a number." },
          },
          { status: 400 }
        );
      }

      const verify = await supabase.auth.signInWithPassword({
        email: user.email,
        password: body.currentPassword,
      });
      if (verify.error) {
        return NextResponse.json(
          { error: "Current password is incorrect.", fields: { currentPassword: "Incorrect." } },
          { status: 400 }
        );
      }

      const { error: pwError } = await supabase.auth.updateUser({
        password: body.newPassword,
      });
      if (pwError) {
        return NextResponse.json(
          { error: pwError.message, fields: { newPassword: pwError.message } },
          { status: 400 }
        );
      }
      await recordActivity(user.id, "account.update", "Password changed");
    }

    const updated = await updateProfile(user.id, patch);

    // Keep the auth email in sync when it changed.
    if (patch.email && isSupabaseConfigured()) {
      const supabase = await createClient();
      if (supabase) {
        const { error: authEmailError } = await supabase.auth.updateUser({
          email: patch.email,
        });
        if (authEmailError) {
          console.warn("[account] auth email sync:", authEmailError.message);
        }
      }
    }

    if (
      patch.name !== undefined ||
      patch.bio !== undefined ||
      patch.timezone !== undefined
    ) {
      await recordActivity(user.id, "account.update", "Profile updated");
      await notify(user.id, {
        type: "info",
        title: "Profile updated",
        body: "Your account details were saved.",
        href: "/dashboard/settings",
      });
    }

    return NextResponse.json({ user: updated ? serialize(updated) : serialize(user) });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: Request): Promise<NextResponse> {
  try {
    const user = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: "You need to sign in to do that." }, { status: 401 });
    }

    if (!isSupabaseConfigured()) {
      return NextResponse.json({ error: "Supabase is not configured." }, { status: 503 });
    }
    const supabase = await createClient();
    if (!supabase) {
      return NextResponse.json({ error: "Supabase is not configured." }, { status: 503 });
    }

    // Confirmation is required — never a single accidental click.
    const body = await readJson<{ email?: string; confirm?: string }>(req);
    if (body.email?.trim().toLowerCase() !== user.email || body.confirm !== "DELETE") {
      return NextResponse.json(
        {
          error: "Confirmation does not match.",
          fields: { confirm: "Type DELETE exactly and confirm your email." },
        },
        { status: 400 }
      );
    }

    const channels = await listChannels(user.id);
    for (const channel of channels) {
      await deleteChannel(user.id, channel.id); // cascades tokens + comments
    }
    for (const key of await listAiKeys(user.id)) {
      await supabase.from("ai_providers").delete().eq("user_id", user.id).eq("id", key.id);
    }
    for (const row of await listComments(user.id)) {
      await supabase.from("comments").delete().eq("user_id", user.id).eq("id", row.id);
    }
    for (const row of await listActivity(user.id)) {
      await supabase.from("activity_logs").delete().eq("user_id", user.id).eq("id", row.id);
    }
    for (const row of await listNotifications(user.id)) {
      await supabase.from("notifications").delete().eq("user_id", user.id).eq("id", row.id);
    }
    await supabase.from("ai_personalities").delete().eq("user_id", user.id);
    await supabase.from("automation_rules").delete().eq("user_id", user.id);

    // Revoke the active session first so the sign-out is immediate.
    await supabase.auth.signOut();

    // Delete the user for real via the service-role admin API.
    const { getServiceRoleConfig } = await import("@/lib/supabase/config");
    const adminCfg = getServiceRoleConfig();
    if (!adminCfg) {
      return NextResponse.json(
        {
          error:
            "Account deletion requires SUPABASE_SERVICE_ROLE_KEY on the server. Set it in .env.local and try again.",
        },
        { status: 503 }
      );
    }
    const response = await fetch(`${adminCfg.url}/auth/v1/admin/users/${user.id}`, {
      method: "DELETE",
      headers: {
        apikey: adminCfg.serviceRoleKey,
        authorization: `Bearer ${adminCfg.serviceRoleKey}`,
      },
    });
    if (!response.ok && response.status !== 404) {
      const text = await response.text();
      console.error("[account/delete] GoTrue admin failed:", response.status, text);
      return NextResponse.json(
        { error: "Could not delete the account. Please contact support." },
        { status: 500 }
      );
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
