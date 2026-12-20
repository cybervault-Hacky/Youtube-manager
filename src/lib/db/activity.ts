import "server-only";
import { uid } from "@/lib/utils";
import { createClient } from "@/lib/supabase/server";
import type { ActivityType, AppNotification } from "@/lib/db/types";

/** Appends an entry to the user's activity log (RLS-scoped).
 * `channelId` attributes the event to a channel for analytics filters. */
export async function recordActivity(
  userId: string,
  type: ActivityType,
  title: string,
  detail?: string,
  channelId?: string | null
): Promise<void> {
  const supabase = await createClient();
  if (!supabase) return;
  await supabase.from("activity_logs").insert({
    user_id: userId,
    type,
    title,
    detail: detail ?? null,
    channel_id: channelId ?? null,
  });
}

/** Creates an in-app notification for the user (RLS-scoped). */
export async function notify(
  userId: string,
  input: {
    type: AppNotification["type"];
    title: string;
    body: string;
    href?: string;
  }
): Promise<void> {
  const supabase = await createClient();
  if (!supabase) return;
  await supabase.from("notifications").insert({
    user_id: userId,
    type: input.type,
    title: input.title,
    body: input.body,
    href: input.href ?? null,
    read: false,
  });
}

export { uid };
