import { redirect } from "next/navigation";
import { PageHeader } from "@/components/dashboard/page-header";
import { PersonalityClient } from "@/components/dashboard/personality-client";
import { getAuthUser } from "@/lib/auth/session";
import { getPersonality, listAiKeys } from "@/lib/db/queries";

export const dynamic = "force-dynamic";

export default async function PersonalityPage() {
  const user = await getAuthUser();
  if (!user) redirect("/login");

  return (
    <div className="anim-fade-in">
      <PageHeader
        title="AI Personality"
        description="Shape how your assistant writes. Every draft across every channel follows this profile."
      />
      <PersonalityClient personality={await getPersonality(user.id)} hasKeys={(await listAiKeys(user.id)).length > 0} />
    </div>
  );
}
