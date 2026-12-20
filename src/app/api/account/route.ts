import { NextResponse } from "next/server";
import { recordActivity } from "@/lib/activity";
import { fail, handleApiError, isUser, readJson, requireApiUser } from "@/lib/api";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { destroySession } from "@/lib/auth/session";
import { deleteAccount, findUserByEmail, updateUser } from "@/lib/store/queries";
import type { NotificationPrefs } from "@/lib/store/types";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** PUT — update profile, preferences, or change password. */
export async function PUT(req: Request): Promise<NextResponse> {
  try {
    const user = await requireApiUser();
    if (!isUser(user)) return user;

    const body = await readJson<{
      name?: string;
      email?: string;
      bio?: string;
      timezone?: string;
      notificationPrefs?: Partial<NotificationPrefs>;
      currentPassword?: string;
      newPassword?: string;
    }>(req);

    const patch: Parameters<typeof updateUser>[1] = {};

    if (body.name !== undefined) {
      const name = body.name.trim();
      if (name.length < 2) return fail(400, "Name is too short.", { name: "Enter at least 2 characters." });
      patch.name = name;
    }

    if (body.email !== undefined) {
      const email = body.email.trim().toLowerCase();
      if (!EMAIL_RE.test(email)) return fail(400, "Invalid email.", { email: "Enter a valid email." });
      const taken = findUserByEmail(email);
      if (taken && taken.id !== user.id)
        return fail(409, "Email already in use.", { email: "That email is already taken." });
      patch.email = email;
    }

    if (body.bio !== undefined) patch.bio = body.bio.trim().slice(0, 400);
    if (body.timezone !== undefined) patch.timezone = body.timezone.trim().slice(0, 60);

    if (body.notificationPrefs && typeof body.notificationPrefs === "object") {
      patch.notificationPrefs = { ...user.notificationPrefs, ...body.notificationPrefs };
    }

    if (body.newPassword !== undefined && body.newPassword !== "") {
      if (body.newPassword.length < 8)
        return fail(400, "Password too short.", { newPassword: "Use at least 8 characters." });
      if (!/[a-zA-Z]/.test(body.newPassword) || !/[0-9]/.test(body.newPassword))
        return fail(400, "Password too weak.", {
          newPassword: "Include at least one letter and one number.",
        });
      if (!body.currentPassword || !verifyPassword(body.currentPassword, user.passwordHash))
        return fail(400, "Wrong current password.", {
          currentPassword: "Current password is incorrect.",
        });
      patch.passwordHash = hashPassword(body.newPassword);
      await recordActivity(user.id, "account.update", "Password changed");
    }

    if (Object.keys(patch).length === 0)
      return fail(400, "Nothing to update.");

    const updated = await updateUser(user.id, patch);
    if (!updated) return fail(404, "Account not found.");

    if (patch.name || patch.email || patch.bio || patch.timezone) {
      await recordActivity(user.id, "account.update", "Profile updated");
    }

    const { passwordHash: _ph, ...safe } = updated;
    return NextResponse.json({ user: safe });
  } catch (err) {
    return handleApiError(err);
  }
}

/** DELETE — permanently remove the account and all associated data. */
export async function DELETE(req: Request): Promise<NextResponse> {
  try {
    const user = await requireApiUser();
    if (!isUser(user)) return user;

    const body = await readJson<{ password?: string }>(req);
    if (!body.password || !verifyPassword(body.password, user.passwordHash))
      return fail(400, "Password incorrect.", { password: "Password is incorrect." });

    await deleteAccount(user.id);
    await destroySession();
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
