import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth/session";
import { listNotifications } from "@/lib/store/queries";
import { DashboardChrome } from "@/components/dashboard/chrome";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  const unread = listNotifications(user.id).filter((n) => !n.read).length;

  return (
    <DashboardChrome
      user={{ id: user.id, name: user.name, email: user.email }}
      unread={unread}
    >
      {children}
    </DashboardChrome>
  );
}
