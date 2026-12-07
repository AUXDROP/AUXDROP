import { ChallengeForm } from "@/components/admin/ChallengeForm";

export default function NewChallengePage() {
  return (
    <section className="flex flex-col gap-4">
      <h2 className="font-display text-lg font-semibold">New challenge</h2>
      <ChallengeForm challenge={null} />
    </section>
  );
}
