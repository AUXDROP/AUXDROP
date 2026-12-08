import clsx from "clsx";
import type { ShowcaseBadge, ShowcaseProjectStats } from "@/lib/seed/showcase";
import { compactNumber } from "@/lib/seed/showcase";

export function VerifiedBadge({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" aria-label="Verified" role="img" data-testid="verified-badge" className={clsx("inline-block h-3.5 w-3.5 shrink-0 align-[-2px]", className)}>
      <path fill="#3B82F6" d="M8 0l1.9 1.6 2.5-.3.8 2.4 2.2 1.2-.6 2.4 1.2 2.2-1.9 1.6-.2 2.5-2.5.4L10 16l-2-1.4L6 16l-1.4-2.1-2.5-.4-.2-2.5L0 9.4l1.2-2.2L.6 4.9l2.2-1.2.8-2.4 2.5.3z" />
      <path fill="none" stroke="#fff" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" d="M4.8 8.2l2.1 2.1 4.3-4.4" />
    </svg>
  );
}

const icon = "h-3.5 w-3.5 shrink-0";
export const PlayIcon = () => <svg viewBox="0 0 16 16" className={icon} fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M4.5 3l8 5-8 5z" strokeLinejoin="round" /></svg>;
export const HeartIcon = ({ className }: { className?: string }) => <svg viewBox="0 0 16 16" className={clsx(icon, className)} fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M8 13.5S2 10 2 6a3 3 0 015.5-1.7h1A3 3 0 0114 6c0 4-6 7.5-6 7.5z" strokeLinejoin="round" /></svg>;
export const CommentIcon = () => <svg viewBox="0 0 16 16" className={icon} fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z" strokeLinejoin="round" /></svg>;
export const TrophyIcon = ({ className }: { className?: string }) => <svg viewBox="0 0 16 16" className={clsx(icon, className)} fill="currentColor"><path d="M4 1.5h8v1.5h2.5v1.5A3 3 0 0111.7 7.5 4 4 0 018.8 10v2h2.7v2.5h-7V12h2.7v-2A4 4 0 014.3 7.5 3 3 0 011.5 4.5V3H4zM3 4.5a1.5 1.5 0 001 1.4V4.5zm10 0h-1v1.4a1.5 1.5 0 001-1.4z" /></svg>;
export const FlameIcon = ({ className }: { className?: string }) => <svg viewBox="0 0 16 16" className={clsx(icon, className)} fill="currentColor"><path d="M8 15a5 5 0 01-5-5c0-3 2.5-4.5 2.5-7.5C8.5 4 9 6 9 7.5 10 7 10.5 6 10.5 5 12 6.5 13 8 13 10a5 5 0 01-5 5z" /></svg>;

/** ▷ plays · ♡ likes · 💬 comments (sample content only). */
export function StatRow({ stats, className }: { stats: ShowcaseProjectStats; className?: string }) {
  return (
    <div className={clsx("tabular flex items-center gap-3.5 text-xs text-ax-silver", className)} data-testid="project-stats">
      <span className="flex items-center gap-1"><PlayIcon />{compactNumber(stats.plays)}</span>
      <span className="flex items-center gap-1"><HeartIcon />{compactNumber(stats.likes)}</span>
      <span className="flex items-center gap-1"><CommentIcon />{compactNumber(stats.comments)}</span>
    </div>
  );
}

const TONES: Record<ShowcaseBadge["tone"], string> = {
  signal: "bg-ax-signal/90 text-ax-white",
  electric: "bg-ax-electric text-ax-white",
  outline: "border border-ax-border text-ax-silver",
};

export function BadgePill({ badge }: { badge: ShowcaseBadge }) {
  return (
    <span className={clsx("rounded px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide", TONES[badge.tone])}>{badge.label}</span>
  );
}
