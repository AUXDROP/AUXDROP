import type { Challenge, ChallengeStatus } from "../types";

export function challengeStatus(c: Pick<Challenge, "startsAt" | "endsAt">, now = Date.now()): ChallengeStatus {
  if (now < Date.parse(c.startsAt)) return "upcoming";
  if (now <= Date.parse(c.endsAt)) return "open";
  return "closed";
}

export const STATUS_LABELS: Record<ChallengeStatus, string> = {
  open: "Open",
  upcoming: "Upcoming",
  closed: "Closed",
};

/** Remaining time split into parts for a countdown. */
export function countdownParts(targetMs: number, now = Date.now()) {
  const total = Math.max(0, Math.floor((targetMs - now) / 1000));
  return {
    total,
    days: Math.floor(total / 86400),
    hours: Math.floor((total % 86400) / 3600),
    minutes: Math.floor((total % 3600) / 60),
    seconds: total % 60,
  };
}

/** "3d 04h 12m 09s", or "4h 12m 09s" under a day. */
export function formatCountdown(targetMs: number, now = Date.now()): string {
  const p = countdownParts(targetMs, now);
  const pad = (n: number) => String(n).padStart(2, "0");
  const hms = `${pad(p.hours)}h ${pad(p.minutes)}m ${pad(p.seconds)}s`;
  return p.days > 0 ? `${p.days}d ${hms}` : hms;
}

/** Spotlight order: open challenges closing soonest, then upcoming soonest, then most recently closed. */
export function sortChallenges(list: Challenge[], now = Date.now()): Challenge[] {
  const rank: Record<ChallengeStatus, number> = { open: 0, upcoming: 1, closed: 2 };
  return [...list].sort((a, b) => {
    const sa = challengeStatus(a, now);
    const sb = challengeStatus(b, now);
    if (sa !== sb) return rank[sa] - rank[sb];
    if (sa === "open") return Date.parse(a.endsAt) - Date.parse(b.endsAt);
    if (sa === "upcoming") return Date.parse(a.startsAt) - Date.parse(b.startsAt);
    return Date.parse(b.endsAt) - Date.parse(a.endsAt);
  });
}

export function formatDeadline(iso: string): string {
  return new Date(iso).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "UTC",
    timeZoneName: "short",
  });
}
