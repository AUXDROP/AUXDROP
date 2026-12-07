/** "2026-12-07 18:45 UTC" (admin screens show UTC so every admin sees the same time). */
export const formatUtc = (iso: string) => `${iso.slice(0, 16).replace("T", " ")} UTC`;
