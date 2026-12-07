import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { getCurrentUser } from "@/lib/auth/session";
import { authUrl } from "@/lib/auth/redirect";
import { getAdminContext } from "@/lib/moderation/backend-for-user";
import { AdminTabs } from "@/components/admin/AdminTabs";

export const metadata: Metadata = { title: "Admin", robots: { index: false, follow: false } };

/**
 * Admin area. Signed-out visitors go to sign in; signed-in non-admins get a
 * plain 404 so the area isn't advertised. Every action re-checks on the server.
 */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect(authUrl("/admin"));
  if (!(await getAdminContext())) notFound();

  return (
    <main className="mx-auto w-full max-w-5xl px-4 pb-32 pt-6 sm:px-6" data-testid="admin">
      <header className="mb-5 flex flex-wrap items-end justify-between gap-3 border-b border-ax-border pb-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-ax-signal">Admin</p>
          <h1 className="font-display text-2xl font-bold tracking-tight">Moderation</h1>
        </div>
        <Link href="/account" className="text-sm text-ax-silver hover:text-ax-white">@{user.username}</Link>
      </header>
      <AdminTabs />
      {children}
    </main>
  );
}
