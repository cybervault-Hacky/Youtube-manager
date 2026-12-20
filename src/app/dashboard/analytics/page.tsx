import { redirect } from "next/navigation";
import { getAuthUser } from "@/lib/auth/session";
import { listChannels } from "@/lib/db/queries";
import { PageHeader } from "@/components/dashboard/page-header";
import { AnalyticsClient } from "./analytics-client";

export const dynamic = "force-dynamic";

/**
 * Analytics page — every figure is computed from actual database records by
 * GET /api/analytics (exact totals + real activity events + real comment
 * rows). The client component handles loading, empty and error states.
 */
export default async function AnalyticsPage() {
  const user = await getAuthUser();
  if (!user) redirect("/login");

  const channels = await listChannels(user.id);

  return (
    <div>
      <PageHeader
        title="Analytics"
        description="Every figure is calculated from your actual comment, reply and activity records — no simulated or estimated metrics."
      />
      <AnalyticsClient channels={channels.map((ch) => ({ id: ch.id, title: ch.title }))} />
    </div>
  );
}
