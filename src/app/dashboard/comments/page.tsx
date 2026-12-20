import { redirect } from "next/navigation";
import { PageHeader } from "@/components/dashboard/page-header";
import { CommentsClient } from "@/components/dashboard/comments-client";
import { getSessionUser } from "@/lib/auth/session";
import { listAiKeys, listChannels, listComments } from "@/lib/store/queries";

export const dynamic = "force-dynamic";

export default async function CommentsPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  const comments = listComments(user.id);
  const channels = listChannels(user.id);
  const hasKeys = listAiKeys(user.id).length > 0;

  return (
    <div className="anim-fade-in">
      <PageHeader
        title="Comment Manager"
        description="Triage every comment, generate AI drafts in your voice, and reply with full approval control."
      />
      <CommentsClient comments={comments} channels={channels} hasKeys={hasKeys} />
    </div>
  );
}
