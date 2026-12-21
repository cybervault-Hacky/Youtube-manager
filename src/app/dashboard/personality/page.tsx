import { redirect } from "next/navigation";
import { PageHeader } from "@/components/dashboard/page-header";
import { PersonalityClient } from "@/components/dashboard/personality-client";
import { getAuthUser } from "@/lib/auth/session";
import { getPersonality, listAiKeys, listChannels } from "@/lib/db/queries";

export const dynamic = "force-dynamic";

export default async function PersonalityPage() {
  const user = await getAuthUser();
  if (!user) redirect("/login");

  const [personality, channels, keys] = await Promise.all([
    getPersonality(user.id),
    listChannels(user.id),
    listAiKeys(user.id),
  ]);

  return (
    <div className="anim-fade-in">
      <PageHeader
        title="AI Personality"
        description="Pick a persona, tune reply style, and preview real AI drafts — per channel or for every channel at once."
      />
      <PersonalityClient
        personality={personality}
        channels={channels.map((c) => ({
          id: c.id,
          title: c.title,
          source: c.source,
          status: c.status,
        }))}
        hasKeys={keys.length > 0}
      />
    </div>
  );
}
