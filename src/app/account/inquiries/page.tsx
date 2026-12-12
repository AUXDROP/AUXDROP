import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { getCurrentUser } from "@/lib/auth/session";
import { authUrl } from "@/lib/auth/redirect";
import { inquiryBackendForCurrentUser } from "@/lib/inquiries/backend-for-user";
import { ReceivedInquiry, UnblockButton } from "@/components/inquiries/InboxItem";
import { INQUIRY_KIND_LABELS } from "@/lib/types";
import { getStudioMemberIds } from "@/lib/studio/context";

export const metadata: Metadata = { title: "Inquiries", robots: { index: false } };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const STATUS: Record<string, string> = {
  sent: "Emailed",
  pending: "Sending",
  failed: "In their AUXDROP inbox",
  not_configured: "In their AUXDROP inbox",
};

/** /account/inquiries: messages from studios (received), what you sent, and blocked senders. */
export default async function InquiriesPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await getCurrentUser();
  if (!user) redirect(authUrl("/account/inquiries"));
  const ctx = await inquiryBackendForCurrentUser();
  const tab = (await searchParams).tab === "sent" ? "sent" : "received";
  const [received, sent, blocked] = ctx.ok
    ? await Promise.all([ctx.backend.listReceived(), ctx.backend.listSent(), ctx.backend.listBlocked()]).catch(() => [[], [], []] as const)
    : [[], [], []];
  const unread = received.filter((i) => !i.readAt).length;
  const studioSenders = await getStudioMemberIds(received.map((i) => i.sender.id));
  const tabClass = (on: boolean) =>
    `rounded-full border px-3.5 py-1.5 text-sm font-semibold ${on ? "border-ax-white bg-ax-white text-ax-black" : "border-ax-border text-ax-silver hover:text-ax-white"}`;

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 pb-32 pt-8 sm:px-6">
      <header>
        <nav aria-label="Breadcrumb" className="mb-2 text-sm text-ax-muted">
          <Link href="/account" className="hover:text-ax-white">Account settings</Link> <span aria-hidden>/</span> <span className="text-ax-silver">Inquiries</span>
        </nav>
        <h1 className="font-display text-3xl font-bold tracking-tight">Inquiries</h1>
        <p className="mt-1 text-sm text-ax-silver">
          Studios contact you through your profile when you&apos;re open to work, or about one of your packs. You get each one by email
          too; replying goes straight to the sender. AUXDROP doesn&apos;t handle contracts or payment.
        </p>
      </header>

      <nav className="flex gap-2" aria-label="Inquiry folders">
        <Link href="/account/inquiries" className={tabClass(tab === "received")} data-testid="tab-received">
          Received <span className="tabular">({received.length})</span>
          {unread > 0 && <span className="ml-1.5 rounded-full bg-ax-signal px-1.5 text-xs text-ax-white tabular">{unread}</span>}
        </Link>
        <Link href="/account/inquiries?tab=sent" className={tabClass(tab === "sent")} data-testid="tab-sent">
          Sent <span className="tabular">({sent.length})</span>
        </Link>
      </nav>

      {!ctx.ok && <p className="text-sm text-status-warning">{ctx.error}</p>}

      {tab === "received" ? (
        received.length > 0 ? (
          <ul className="flex flex-col gap-3">
            {received.map((i) => <ReceivedInquiry key={i.id} inquiry={i} fromStudio={studioSenders.has(i.sender.id)} />)}
          </ul>
        ) : (
          <div className="rounded-xl border border-dashed border-ax-border px-6 py-12 text-center" data-testid="inquiries-empty">
            <p className="font-display text-lg font-semibold">No inquiries yet</p>
            <p className="mx-auto mt-1 max-w-md text-sm text-ax-silver">
              Turn on &ldquo;Open to work&rdquo; in your profile so studios can contact you, and list a pack to show what you sell.
            </p>
            <div className="mt-4 flex justify-center gap-2">
              <Link href="/account/profile" className="rounded-full bg-ax-signal px-4 py-2 text-sm font-semibold hover:bg-ax-signal/90">Edit profile</Link>
              <Link href="/packs/new" className="rounded-full border border-ax-border px-4 py-2 text-sm font-semibold hover:border-ax-silver">List a pack</Link>
            </div>
          </div>
        )
      ) : sent.length > 0 ? (
        <ul className="flex flex-col gap-3">
          {sent.map((i) => (
            <li key={i.id} className="rounded-xl border border-ax-border bg-ax-dark p-4" data-testid="inquiry-sent">
              <p className="flex items-start justify-between gap-3">
                <span className="line-clamp-1 font-semibold">{i.subject}</span>
                <span className="tabular shrink-0 text-xs text-ax-muted">{new Date(i.createdAt).toLocaleDateString("en-US", { dateStyle: "medium" })}</span>
              </p>
              <p className="text-xs text-ax-silver">
                To <Link href={`/u/${i.recipient.username}`} className="text-ax-white hover:underline">{i.recipient.displayName}</Link> · {INQUIRY_KIND_LABELS[i.kind]}
                {i.pack && <> · {i.pack.title}</>} · {STATUS[i.emailStatus] ?? "Sent"}
              </p>
              <p className="mt-2 line-clamp-3 whitespace-pre-line text-sm text-ax-silver">{i.message}</p>
            </li>
          ))}
        </ul>
      ) : (
        <div className="rounded-xl border border-dashed border-ax-border px-6 py-12 text-center">
          <p className="font-display text-lg font-semibold">You haven&apos;t contacted anyone yet</p>
          <Link href="/studios" className="mt-4 inline-block rounded-full bg-ax-signal px-4 py-2 text-sm font-semibold hover:bg-ax-signal/90">Find creators for your game</Link>
        </div>
      )}

      {blocked.length > 0 && (
        <section aria-labelledby="blocked-h" className="rounded-xl border border-ax-border bg-ax-dark p-4">
          <h2 id="blocked-h" className="font-display text-base font-semibold">Blocked senders</h2>
          <ul className="mt-2 flex flex-col gap-1.5">
            {blocked.map((b) => (
              <li key={b.id} className="flex items-center justify-between text-sm">
                <span>{b.displayName} <span className="text-ax-muted">@{b.username}</span></span>
                <UnblockButton senderId={b.id} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
