import { redirect } from "next/navigation";
import { PageHeader } from "@/components/dashboard/page-header";
import { AutomationClient } from "@/components/dashboard/automation-client";
import { getAuthUser } from "@/lib/auth/session";
import { buildAutomationStatus } from "@/lib/automation/status";
import { getAutomation, listAiKeys } from "@/lib/db/queries";

export const dynamic = "force-dynamic";

export default async function AutomationPage() {
  const user = await getAuthUser();
  if (!user) redirect("/login");

  const [automation, status, keys] = await Promise.all([
    getAutomation(user.id),
    buildAutomationStatus(user.id),
    listAiKeys(user.id),
  ]);

  // Never ship key material to the client — only what the selector needs.
  const keyOptions = keys.map((k) => ({
    id: k.id,
    provider: k.provider,
    label: k.label,
    model: k.model,
  }));

  return (
    <div className="anim-fade-in">
      <PageHeader
        title="Automation Settings"
        description="Live engine status, approval-queue defaults and the guardrails around every automatic action."
      />
      <AutomationClient
        automation={automation}
        status={status}
        hasKeys={keyOptions.length > 0}
        keys={keyOptions}
      />
    </div>
  );
}
