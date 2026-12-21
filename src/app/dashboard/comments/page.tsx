import { redirect } from "next/navigation";
import { PageHeader } from "@/components/dashboard/page-header";
import { CommentsClient } from "@/components/dashboard/comments-client";
import { getAuthUser } from "@/lib/auth/session";
import {
  getAutomation,
  listAiKeys,
  listChannels,
  listCommentsPage,
} from "@/lib/db/queries";

export const dynamic = "force-dynamic";

export default async function CommentsPage() {
  const user = await getAuthUser();
  if (!user) redirect("/login");

  const page = await listCommentsPage(user.id, { page: 1, pageSize: 20 });
  const channels = await listChannels(user.id);
  const hasKeys = (await listAiKeys(user.id)).length > 0;
  const automation = await getAutomation(user.id);
  const autoMode = automation.autoReply && !automation.reviewBeforeSend;

  return (
    <div className="anim-fade-in">
      <PageHeader
        title="Comment Manager"
        description="Sync live comments, triage with AI classification, and reply with full approval control."
      />
      <CommentsClient
        initial={page}
        channels={channels}
        hasKeys={hasKeys}
        autoMode={autoMode}
      />
    </div>
  );
}
