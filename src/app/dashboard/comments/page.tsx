import { redirect } from "next/navigation";
import { PageHeader } from "@/components/dashboard/page-header";
import { CommentsClient } from "@/components/dashboard/comments-client";
import { getAuthUser } from "@/lib/auth/session";
import { listAiKeys, listChannels, listComments } from "@/lib/db/queries";

export const dynamic = "force-dynamic";

export default async function CommentsPage() {
  const user = await getAuthUser();
  if (!user) redirect("/login");

  const comments = await listComments(user.id);
  const channels = await listChannels(user.id);
  const hasKeys = (await listAiKeys(user.id)).length > 0;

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
