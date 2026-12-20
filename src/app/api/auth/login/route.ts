import { NextResponse } from "next/server";
import { recordActivity } from "@/lib/activity";
import { verifyPassword } from "@/lib/auth/password";
import { createSession } from "@/lib/auth/session";
import { fail, handleApiError, readJson } from "@/lib/api";
import { findUserByEmail } from "@/lib/store/queries";
import { validateLogin } from "@/lib/validation";

export async function POST(req: Request): Promise<NextResponse> {
  try {
    const body = await readJson<{ email?: string; password?: string }>(req);
    const { ok: valid, errors } = validateLogin(body);
    if (!valid) return fail(400, "Please fix the highlighted fields.", errors);

    const user = findUserByEmail(body.email!);
    if (!user || !verifyPassword(body.password!, user.passwordHash)) {
      return fail(401, "Incorrect email or password.", {
        password: "Incorrect email or password.",
      });
    }

    await createSession(user.id);
    await recordActivity(user.id, "account.login", "Signed in", user.email);

    return NextResponse.json({ user: { id: user.id, name: user.name, email: user.email } });
  } catch (err) {
    return handleApiError(err);
  }
}
