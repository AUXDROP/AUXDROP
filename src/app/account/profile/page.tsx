import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { getCurrentUser } from "@/lib/auth/session";
import { authUrl } from "@/lib/auth/redirect";
import { getCreatorPortfolio } from "@/lib/projects/queries";
import { ProfileEditor } from "@/components/profile/ProfileEditor";

export const metadata: Metadata = { title: "Edit profile", robots: { index: false } };

export default async function EditProfilePage() {
  const user = await getCurrentUser();
  if (!user) redirect(authUrl("/account/profile"));
  const data = await getCreatorPortfolio(user.username);
  if (!data) redirect("/account");

  return (
    <main className="mx-auto w-full max-w-6xl px-4 pb-32 pt-8 sm:px-6">
      <header className="mb-8">
        <nav aria-label="Breadcrumb" className="mb-2 text-sm text-ax-muted">
          <Link href="/account" className="hover:text-ax-white">Account settings</Link> <span aria-hidden>/</span> <span className="text-ax-silver">Edit profile</span>
        </nav>
        <h1 className="font-display text-3xl font-bold tracking-tight">Edit profile</h1>
        <p className="mt-1 text-sm text-ax-silver">
          Shown on <span className="text-ax-white">/u/{user.username}</span> and in the Creators directory.
        </p>
      </header>
      <ProfileEditor profile={data.profile} />
    </main>
  );
}
