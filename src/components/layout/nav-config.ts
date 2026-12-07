/**
 * Top-level sections. CLAUDE.md: keep unbuilt sections out of the active top
 * navigation, so flip `enabled` as each slice ships.
 */
export const NAV_ITEMS = [
  { href: "/", label: "Explore", enabled: true },
  { href: "/challenges", label: "Challenges", enabled: false },
  { href: "/creators", label: "Creators", enabled: false },
] as const;

export const visibleNavItems = () => NAV_ITEMS.filter((i) => i.enabled);
