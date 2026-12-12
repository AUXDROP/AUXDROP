import type { Metadata } from "next";
import { pageMetadata } from "@/lib/seo/metadata";
import { OptOutForm } from "@/components/marketing/OptOutForm";

export const metadata: Metadata = pageMetadata({
  title: "Don't contact me",
  description: "Ask AUXDROP not to contact you again about the platform.",
  path: "/opt-out",
  noindex: true,
});

/** Public opt-out for anyone AUXDROP reached out to (linked from every direct message). */
export default function OptOutPage() {
  return (
    <main className="mx-auto w-full max-w-lg px-4 pb-32 pt-10 sm:px-6">
      <h1 className="font-display text-2xl font-bold tracking-tight">Don&apos;t contact me</h1>
      <p className="mt-2 text-sm text-ax-silver">
        If someone from AUXDROP messaged you about the platform and you&apos;d rather not hear from us, enter the username or
        link we contacted. We&apos;ll stop, and we won&apos;t add you again. We only ever reach out by hand, one person at a time.
      </p>
      <div className="mt-6">
        <OptOutForm />
      </div>
    </main>
  );
}
