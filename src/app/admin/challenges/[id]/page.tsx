import { notFound } from "next/navigation";
import { z } from "zod";
import { getAdminContext } from "@/lib/moderation/backend-for-user";
import { ChallengeForm } from "@/components/admin/ChallengeForm";

type Params = Promise<{ id: string }>;

export default async function EditChallengePage({ params }: { params: Params }) {
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const ctx = await getAdminContext();
  // Layout and page render in parallel, so check here too.
  if (!ctx) notFound();
  const challenge = await ctx.backend.getChallenge(id);
  if (!challenge) notFound();
  return (
    <section className="flex flex-col gap-4">
      <h2 className="font-display text-lg font-semibold">Edit challenge</h2>
      <ChallengeForm challenge={challenge} />
    </section>
  );
}
