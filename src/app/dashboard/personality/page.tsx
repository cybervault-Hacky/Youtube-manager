import { redirect } from "next/navigation";
import { PageHeader } from "@/components/dashboard/page-header";
import { PersonalityClient } from "@/components/dashboard/personality-client";
import { getSessionUser } from "@/lib/auth/session";
import { getPersonality, listAiKeys } from "@/lib/store/queries";

export const dynamic = "force-dynamic";

export default async function PersonalityPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  return (
    <div className="anim-fade-in">
      <PageHeader
        title="AI Personality"
        description="Shape how your assistant writes. Every draft across every channel follows this profile."
      />
      <PersonalityClient personality={getPersonality(user.id)} hasKeys={listAiKeys(user.id).length > 0} />
    </div>
  );
}
