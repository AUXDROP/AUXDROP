import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { Inter, Space_Grotesk } from "next/font/google";
import { TopNav } from "@/components/layout/TopNav";
import { SideNav } from "@/components/layout/SideNav";
import { getCurrentUser } from "@/lib/auth/session";
import { AudioPlayerProvider } from "@/components/audio/AudioPlayerProvider";
import { getSiteUrl } from "@/lib/env";
import { isIndexableDeployment, SITE_DESCRIPTION, SITE_KEYWORDS, SITE_NAME, SITE_TITLE } from "@/lib/seo/metadata";
import { organizationJsonLd, websiteJsonLd } from "@/lib/seo/structured-data";
import { JsonLd } from "@/components/seo/JsonLd";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-space-grotesk",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(getSiteUrl()),
  title: { default: SITE_TITLE, template: "%s · AUXDROP" },
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  keywords: SITE_KEYWORDS,
  category: "games",
  creator: SITE_NAME,
  publisher: SITE_NAME,
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    siteName: SITE_NAME,
    locale: "en_US",
    url: "/",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
  },
  twitter: { card: "summary_large_image", title: SITE_TITLE, description: SITE_DESCRIPTION },
  // Preview/Development deployments stay out of search results; production is indexed.
  robots: isIndexableDeployment()
    ? { index: true, follow: true, googleBot: { index: true, follow: true, "max-image-preview": "large", "max-snippet": -1 } }
    : { index: false, follow: false },
  formatDetection: { telephone: false, address: false, email: false },
};

export const viewport: Viewport = { themeColor: "#09090B", colorScheme: "dark" };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  return (
    <html lang="en" className={`${inter.variable} ${spaceGrotesk.variable}`}>
      <body className="min-h-dvh bg-ax-black text-ax-white">
        <JsonLd data={[websiteJsonLd(), organizationJsonLd()]} />
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-[60] focus:rounded focus:bg-ax-white focus:px-3 focus:py-1.5 focus:text-ax-black"
        >
          Skip to content
        </a>
        <AudioPlayerProvider>
          <SideNav signedIn={Boolean(user)} />
          <div className="pb-16 lg:pb-0 lg:pl-60">
            <TopNav user={user} />
            <div id="main">{children}</div>
            <footer className="px-4 pb-28 pt-2 text-xs text-ax-muted lg:hidden">
              <nav aria-label="Site" className="flex gap-4">
                <Link href="/studios" className="hover:text-ax-white">For studios</Link>
                <Link href="/about" className="hover:text-ax-white">About</Link>
                <Link href="/help" className="hover:text-ax-white">Help</Link>
              </nav>
            </footer>
          </div>
        </AudioPlayerProvider>
      </body>
    </html>
  );
}
