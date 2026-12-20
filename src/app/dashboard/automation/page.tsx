import { redirect } from "next/navigation";
import { PageHeader } from "@/components/dashboard/page-header";
import { AutomationClient } from "@/components/dashboard/automation-client";
import { getSessionUser } from "@/lib/auth/session";
import { getAutomation, listAiKeys } from "@/lib/store/queries";

export const dynamic = "force-dynamic";

export default async function AutomationPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  return (
    <div className="anim-fade-in">
      <PageHeader
        title="Automation Settings"
        description="Decide how much autonomy your assistant has. Review-before-send is the safe default."
      />
      <AutomationClient
        automation={getAutomation(user.id)}
        hasKeys={listAiKeys(user.id).length > 0}
      />
    </div>
  );
}
