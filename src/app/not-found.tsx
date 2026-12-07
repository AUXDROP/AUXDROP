import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Not found" };

/**
 * App-level 404. If a deploy shows this page, Next.js is running and only the
 * path is missing; Vercel's plain "404: NOT_FOUND" page means the deployment
 * itself isn't serving the app (see README → Deploying to Vercel).
 */
export default function NotFound() {
  return (
    <main data-testid="not-found" className="mx-auto flex max-w-xl flex-col items-center gap-3 px-6 py-24 text-center">
      <p className="font-display text-sm font-semibold uppercase tracking-widest text-ax-signal">404</p>
      <h1 className="font-display text-2xl font-bold">Page not found</h1>
      <p className="text-sm text-ax-silver">
        This one dropped out of the mix. The link may be old, or the project or creator may not be public.
      </p>
      <Link
        href="/"
        className="mt-3 rounded-md bg-ax-signal px-4 py-2 text-sm font-semibold text-ax-white hover:bg-ax-signal/90"
      >
        Back to Explore
      </Link>
    </main>
  );
}
