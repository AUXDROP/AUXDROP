/**
 * Top-level sections (left rail on desktop, bottom tab bar on mobile).
 * CLAUDE.md: keep unbuilt sections out of the active navigation, so flip
 * `enabled` as each slice ships.
 */
export const NAV_ITEMS = [
  { href: "/", label: "Explore", icon: "explore", enabled: true },
  { href: "/projects", label: "Projects", icon: "projects", enabled: true },
  // Stage 3: pack listings that link out to the creator's own store.
  { href: "/packs", label: "Packs", icon: "packs", enabled: true },
  { href: "/creators", label: "Creators", icon: "creators", enabled: true },
  // Free game-audio briefs: kept, but below the core sections (Stage 1 plan).
  { href: "/challenges", label: "Challenges", icon: "challenges", enabled: true },
] as const;

/** Secondary links under the sections (rail on desktop, footer on phones). */
export const INFO_LINKS = [
  { href: "/studios", label: "For studios", icon: "studios" },
  { href: "/tools/engine-packager", label: "Free packager", icon: "packager" },
  { href: "/about", label: "About", icon: "about" },
  { href: "/help", label: "Help", icon: "help" },
] as const;

export type NavIcon = (typeof NAV_ITEMS)[number]["icon"] | (typeof INFO_LINKS)[number]["icon"] | "account" | "publish";

export const visibleNavItems = () => NAV_ITEMS.filter((i) => i.enabled);

/** Whether a nav item is the current section. Explore also owns /explore. */
export function isActiveSection(href: string, pathname: string): boolean {
  if (href === "/") return pathname === "/" || pathname === "/explore";
  return pathname === href || pathname.startsWith(`${href}/`);
}
