import { NextResponse } from "next/server";
import { notify, recordActivity } from "@/lib/activity";
import { verifyPassword } from "@/lib/auth/password";
import { createSession } from "@/lib/auth/session";
import { handleApiError } from "@/lib/api";
import { createUser, findUserByEmail } from "@/lib/store/queries";
import { hashPassword } from "@/lib/auth/password";

const DEMO_EMAIL = "demo@ai-youtube-manager.app";
const DEMO_PASSWORD = "demo-dashboard-2026";

/**
 * Creates (once) and signs in to a local demo account so the product can be
 * explored immediately. Everything it touches is real: a real user row, a real
 * session cookie, real settings persistence.
 */
export async function POST(): Promise<NextResponse> {
  try {
    let user = findUserByEmail(DEMO_EMAIL);
    if (!user) {
      user = await createUser({
        name: "Demo Creator",
        email: DEMO_EMAIL,
        passwordHash: hashPassword(DEMO_PASSWORD),
      });
      await recordActivity(user.id, "account.register", "Demo account created", user.email);
      await notify(user.id, {
        type: "welcome",
        title: "Welcome to your demo workspace",
        body: "This workspace uses clearly-labelled sample comments. Connect a real channel to go live.",
        href: "/dashboard/channels",
      });
    }

    await createSession(user.id);
    await recordActivity(user.id, "account.login", "Signed in (demo)", user.email);
    return NextResponse.json({ user: { id: user.id, name: user.name, email: user.email } });
  } catch (err) {
    return handleApiError(err);
  }
}
