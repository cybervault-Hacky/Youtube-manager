import { redirect } from "next/navigation";
import { getAuthUser } from "@/lib/auth/session";
import { listNotifications } from "@/lib/db/queries";
import { DashboardChrome } from "@/components/dashboard/chrome";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getAuthUser();
  if (!user) redirect("/login");

  const unread = (await listNotifications(user.id)).filter((n) => !n.read).length;

  return (
    <DashboardChrome
      user={{ id: user.id, name: user.name, email: user.email }}
      unread={unread}
    >
      {children}
    </DashboardChrome>
  );
}
