import type { Metadata, Viewport } from "next";
import { Inter, Space_Grotesk } from "next/font/google";
import { TopNav } from "@/components/layout/TopNav";
import { AudioPlayerProvider } from "@/components/audio/AudioPlayerProvider";
import { getSiteUrl } from "@/lib/env";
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
  title: { default: "AUXDROP · Explore music portfolios", template: "%s · AUXDROP" },
  description: "Portfolios, discovery, and free challenges for music producers, engineers, sound designers, and composers.",
};

export const viewport: Viewport = { themeColor: "#09090B", colorScheme: "dark" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${spaceGrotesk.variable}`}>
      <body className="min-h-dvh bg-ax-black text-ax-white">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-[60] focus:rounded focus:bg-ax-white focus:px-3 focus:py-1.5 focus:text-ax-black"
        >
          Skip to content
        </a>
        <AudioPlayerProvider>
          <TopNav />
          <div id="main">{children}</div>
        </AudioPlayerProvider>
      </body>
    </html>
  );
}
