import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { getCurrentUser } from "@/lib/auth/session";
import { authUrl } from "@/lib/auth/redirect";
import { signOutAction } from "@/app/auth/actions";
import { DeleteAccountForm } from "@/components/auth/DeleteAccountForm";
import { getAdminContext } from "@/lib/moderation/backend-for-user";

export const metadata: Metadata = { title: "Account", robots: { index: false } };

export default async function AccountPage() {
  const user = await getCurrentUser();
  if (!user) redirect(authUrl("/account"));
  const isAdmin = !!(await getAdminContext());
  const card = "flex flex-col gap-3 rounded-xl border border-ax-border bg-ax-dark p-5";

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 pb-32 pt-8 sm:px-6">
      <header>
        <h1 className="font-display text-3xl font-bold tracking-tight">Account settings</h1>
        <p className="mt-1 text-sm text-ax-silver">
          Signed in as <span className="text-ax-white">{user.email}</span> ·{" "}
          <Link href={`/u/${user.username}`} className="text-ax-white hover:underline">@{user.username}</Link>
        </p>
      </header>

      <section className={card} aria-labelledby="profile-h">
        <h2 id="profile-h" className="font-display text-lg font-semibold">Creator profile</h2>
        <p className="text-sm text-ax-silver">Your public portfolio is where visitors discover your work, roles, and links.</p>
        <div className="flex flex-wrap gap-2">
          <Link href="/account/profile" data-testid="edit-profile-link" className="rounded-full bg-ax-signal px-4 py-2 text-sm font-semibold hover:bg-ax-signal/90">
            Edit profile
          </Link>
          <Link href={`/u/${user.username}`} className="rounded-full border border-ax-border px-4 py-2 text-sm font-semibold hover:border-ax-silver">
            View portfolio
          </Link>
        </div>
      </section>

      <section className={card} aria-labelledby="inquiries-h">
        <h2 id="inquiries-h" className="font-display text-lg font-semibold">Inquiries &amp; packs</h2>
        <p className="text-sm text-ax-silver">Messages from studios, what you&apos;ve sent, and your pack listings.</p>
        <div className="flex flex-wrap gap-2">
          <Link href="/account/inquiries" data-testid="inquiries-link" className="rounded-full border border-ax-border px-4 py-2 text-sm font-semibold hover:border-ax-silver">
            Open inquiries
          </Link>
          <Link href="/packs/new" className="rounded-full border border-ax-border px-4 py-2 text-sm font-semibold hover:border-ax-silver">
            List a pack
          </Link>
        </div>
      </section>

      <section className={card} aria-labelledby="selling-h">
        <h2 id="selling-h" className="font-display text-lg font-semibold">Selling, buying &amp; Scout Desk</h2>
        <p className="text-sm text-ax-silver">Payouts and sales, packs you bought, custom commissions, Creator Pro, and AUXDROP Studio for hiring.</p>
        <div className="flex flex-wrap gap-2">
          {([
            ["/account/selling", "Selling & payouts", "selling-link"],
            ["/account/purchases", "Purchases", "purchases-link"],
            ["/account/commissions", "Scout Desk", "commissions-link"],
            ["/account/plan", "Creator Pro", "plan-link"],
            ["/account/analytics", "Analytics", "analytics-link"],
            ["/account/studio", "AUXDROP Studio", "studio-link"],
          ] as const).map(([href, label, id]) => (
            <Link key={href} href={href} data-testid={id} className="rounded-full border border-ax-border px-4 py-2 text-sm font-semibold hover:border-ax-silver">
              {label}
            </Link>
          ))}
        </div>
      </section>

      {isAdmin && (
        <section className={`${card} border-ax-signal/40`} aria-labelledby="admin-h">
          <h2 id="admin-h" className="font-display text-lg font-semibold">Admin</h2>
          <p className="text-sm text-ax-silver">Review reports, hide content, and manage challenges.</p>
          <Link href="/admin" data-testid="admin-link" className="self-start rounded-md bg-ax-signal px-4 py-2 text-sm font-semibold hover:bg-ax-signal/90">
            Open admin
          </Link>
        </section>
      )}

      <section className={card} aria-labelledby="export-h">
        <h2 id="export-h" className="font-display text-lg font-semibold">Export your data</h2>
        <p className="text-sm text-ax-silver">
          Download a JSON file with your account, profile, projects, packs and files, purchases, sales, commissions, credits, challenge entries, inquiries, reports, and upload history.
        </p>
        <a href="/api/account/export" download data-testid="export-data"
          className="self-start rounded-md border border-ax-border px-4 py-2 text-sm font-semibold hover:border-ax-silver">
          Download my data
        </a>
      </section>

      <section className={card} aria-labelledby="signout-h">
        <h2 id="signout-h" className="font-display text-lg font-semibold">Sign out</h2>
        <form action={signOutAction}>
          <input type="hidden" name="next" value="/" />
          <button type="submit" data-testid="sign-out" className="rounded-md border border-ax-border px-4 py-2 text-sm font-semibold hover:border-ax-silver">
            Sign out
          </button>
        </form>
      </section>

      <section className={`${card} border-status-error/40`} aria-labelledby="delete-h">
        <h2 id="delete-h" className="font-display text-lg font-semibold text-status-error">Delete account</h2>
        <p className="text-sm text-ax-silver">
          Permanently removes your profile, projects, packs, inquiries, uploaded audio and artwork, and challenge entries. Credits on other
          creators&apos; projects keep your name but stop linking to you. This can&apos;t be undone, so export your data first.
        </p>
        <DeleteAccountForm username={user.username} />
      </section>
    </main>
  );
}
