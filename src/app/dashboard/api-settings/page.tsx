import { redirect } from "next/navigation";
import { PageHeader } from "@/components/dashboard/page-header";
import { ApiSettingsClient } from "@/components/dashboard/api-settings-client";
import { getSessionUser } from "@/lib/auth/session";
import { listAiKeys } from "@/lib/store/queries";

export const dynamic = "force-dynamic";

export default async function ApiSettingsPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  const keys = listAiKeys(user.id).map(({ encrypted: _e, ...safe }) => safe);

  return (
    <div className="anim-fade-in">
      <PageHeader
        title="AI API Settings"
        description="Bring your own key. We call your chosen provider directly — keys are encrypted with AES-256-GCM and never shown in full again."
      />
      <ApiSettingsClient keys={keys} />
    </div>
  );
}
