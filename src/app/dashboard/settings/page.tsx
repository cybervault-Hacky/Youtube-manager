import { redirect } from "next/navigation";
import { PageHeader } from "@/components/dashboard/page-header";
import { SettingsClient } from "@/components/dashboard/settings-client";
import { getSessionUser } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  return (
    <div className="anim-fade-in">
      <PageHeader
        title="Account Settings"
        description="Manage your profile, security and notification preferences."
      />
      <SettingsClient
        user={{
          id: user.id,
          name: user.name,
          email: user.email,
          bio: user.bio,
          timezone: user.timezone,
          createdAt: user.createdAt,
          notificationPrefs: user.notificationPrefs,
        }}
      />
    </div>
  );
}
