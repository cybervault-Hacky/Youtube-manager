import { NextResponse } from "next/server";
import { notify, recordActivity } from "@/lib/activity";
import { createSession } from "@/lib/auth/session";
import { hashPassword } from "@/lib/auth/password";
import { fail, handleApiError, readJson } from "@/lib/api";
import { createUser, findUserByEmail } from "@/lib/store/queries";
import { validateRegister } from "@/lib/validation";

export async function POST(req: Request): Promise<NextResponse> {
  try {
    const body = await readJson<{
      name?: string;
      email?: string;
      password?: string;
      confirm?: string;
      acceptTerms?: boolean;
    }>(req);

    const { ok: valid, errors } = validateRegister(body);
    if (!valid) return fail(400, "Please fix the highlighted fields.", errors);

    if (findUserByEmail(body.email!)) {
      return fail(409, "An account with that email already exists.", {
        email: "This email is already registered. Try signing in instead.",
      });
    }

    const user = await createUser({
      name: body.name!,
      email: body.email!,
      passwordHash: hashPassword(body.password!),
    });

    await createSession(user.id);
    await recordActivity(user.id, "account.register", "Account created", user.email);
    await notify(user.id, {
      type: "welcome",
      title: "Welcome to AI YouTube Manager 🎉",
      body: "Connect your first channel and add an AI API key to start managing comments.",
      href: "/dashboard/channels",
    });

    return NextResponse.json(
      { user: { id: user.id, name: user.name, email: user.email } },
      { status: 201 }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
