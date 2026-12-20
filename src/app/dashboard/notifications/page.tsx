import { redirect } from "next/navigation";
import { PageHeader } from "@/components/dashboard/page-header";
import { NotificationsClient } from "@/components/dashboard/notifications-client";
import { getAuthUser } from "@/lib/auth/session";
import { listNotifications } from "@/lib/db/queries";

export const dynamic = "force-dynamic";

export default async function NotificationsPage() {
  const user = await getAuthUser();
  if (!user) redirect("/login");

  return (
    <div className="anim-fade-in">
      <PageHeader
        title="Notifications"
        description="Workspace alerts — welcomes, connection events and important AI activity."
      />
      <NotificationsClient notifications={await listNotifications(user.id)} />
    </div>
  );
}
