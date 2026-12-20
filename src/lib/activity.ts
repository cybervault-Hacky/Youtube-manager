import { uid } from "@/lib/utils";
import { updateDb } from "@/lib/store/db";
import type { ActivityType, AppNotification } from "@/lib/store/types";

export async function recordActivity(
  userId: string,
  type: ActivityType,
  title: string,
  detail?: string
): Promise<void> {
  await updateDb((db) => {
    db.activity.unshift({
      id: uid("act"),
      userId,
      type,
      title,
      detail,
      createdAt: new Date().toISOString(),
    });
    if (db.activity.length > 500) db.activity.length = 500;
  });
}

export async function notify(
  userId: string,
  input: {
    type: AppNotification["type"];
    title: string;
    body: string;
    href?: string;
  }
): Promise<void> {
  await updateDb((db) => {
    db.notifications.unshift({
      id: uid("ntf"),
      userId,
      type: input.type,
      title: input.title,
      body: input.body,
      href: input.href,
      read: false,
      createdAt: new Date().toISOString(),
    });
    if (db.notifications.length > 200) db.notifications.length = 200;
  });
}
