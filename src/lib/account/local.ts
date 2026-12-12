/** Data export + account deletion for the in-memory backend (mirrors export_my_data / delete_my_account). */
import { localStore } from "../local/store";

export function exportLocalData(userId: string) {
  const s = localStore();
  const user = s.users.get(userId);
  if (!user) return null;
  const profile = s.profiles.get(userId);
  const username = profile?.username;
  const projects = [...s.projects.values()].filter((p) => p.creatorId === userId);
  return {
    format_version: 4,
    exported_at: new Date().toISOString(),
    account: { id: user.id, email: user.email, created_at: user.createdAt },
    profile: profile ?? null,
    projects,
    credited_on: [...s.projects.values()].flatMap((p) =>
      p.credits.filter((c) => username && c.creditedUsername === username).map((c) => ({ project_id: p.id, ...c })),
    ),
    packs: [...s.packs.values()].filter((p) => p.creatorId === userId),
    pack_files: [...s.packFiles.values()].filter((f) => f.creatorId === userId),
    purchases: [...s.orders.values()].filter((o) => o.buyerId === userId),
    sales: [...s.orders.values()].filter((o) => o.creatorId === userId).map(({ licenseKey: _k, ...o }) => o),
    commissions: [...s.commissions.values()].filter((c) => c.studioId === userId || c.creatorId === userId),
    plan: s.plans.get(userId) ?? null,
    payout_account: s.payouts.has(userId) ? { connected: true } : null,
    // Mirrors export_my_studio_data() (merged by exportMyData in Supabase mode).
    studio: {
      plan: (() => {
        const p = s.studioPlans.get(userId);
        return p ? { plan: p.plan, status: p.status, current_period_end: p.currentPeriodEnd } : null;
      })(),
      shortlist: [...s.studioShortlist.values()].filter((r) => r.studioId === userId).map((r) => ({ creator_id: r.creatorId, note: r.note, created_at: r.createdAt })),
      saved_searches: [...s.studioSavedSearches.values()].filter((r) => r.studioId === userId).map((r) => ({ name: r.name, scope: r.scope, query: r.query, created_at: r.createdAt })),
    },
    challenge_submissions: [...s.submissions.values()].filter((x) => x.creatorId === userId),
    inquiries_sent: [...s.inquiries.values()].filter((i) => i.senderId === userId),
    inquiries_received: [...s.inquiries.values()].filter((i) => i.recipientId === userId),
    inquiry_blocks: [...s.inquiryBlocks].filter((k) => k.startsWith(`${userId}:`)).map((k) => ({ blocked_id: k.split(":")[1] })),
    moderation_reports_filed: [...s.reports.values()].filter((r) => r.reporterId === userId),
    uploads: s.uploadLog
      .filter((e) => e.userId === userId)
      .map((e) => ({ bucket: e.bucket, path: e.path, created_at: new Date(e.createdAt).toISOString() })),
  };
}

export function deleteLocalAccount(userId: string): boolean {
  const s = localStore();
  if (!s.users.has(userId)) return false;
  const username = s.profiles.get(userId)?.username;
  for (const [id, p] of s.projects) if (p.creatorId === userId) s.projects.delete(id);
  // Credits on other people's projects keep the name but lose the profile link.
  for (const p of s.projects.values()) {
    for (const c of p.credits) if (username && c.creditedUsername === username) c.creditedUsername = undefined;
  }
  for (const [id, x] of s.submissions) if (x.creatorId === userId) s.submissions.delete(id);
  for (const [id, p] of s.packs) {
    if (p.creatorId !== userId) continue;
    s.packs.delete(id);
    for (const [fid, f] of s.packFiles) if (f.packId === id) s.packFiles.delete(fid);
    for (const o of s.orders.values()) if (o.packId === id) o.packId = null;
  }
  // Orders are financial records: keep them, drop the link to this account (on delete set null).
  for (const o of s.orders.values()) {
    if (o.buyerId === userId) o.buyerId = null;
    if (o.creatorId === userId) o.creatorId = null;
  }
  for (const [id, c] of s.commissions) if (c.studioId === userId || c.creatorId === userId) s.commissions.delete(id);
  s.payouts.delete(userId);
  s.plans.delete(userId);
  // studio_plans / studio_shortlist / studio_saved_searches cascade from profiles (both sides of a shortlist).
  s.studioPlans.delete(userId);
  for (const [k, r] of s.studioShortlist) if (r.studioId === userId || r.creatorId === userId) s.studioShortlist.delete(k);
  for (const [k, r] of s.studioSavedSearches) if (r.studioId === userId) s.studioSavedSearches.delete(k);
  // creator_stats_daily cascades from profiles.
  for (const [k, r] of s.stats) if (r.creatorId === userId) s.stats.delete(k);
  for (const [id, i] of s.inquiries) if (i.senderId === userId || i.recipientId === userId) s.inquiries.delete(id);
  for (const k of [...s.inquiryBlocks]) if (k.startsWith(`${userId}:`) || k.endsWith(`:${userId}`)) s.inquiryBlocks.delete(k);
  for (const [key, o] of s.objects) if (o.ownerId === userId) s.objects.delete(key);
  for (let i = s.uploadLog.length - 1; i >= 0; i--) if (s.uploadLog[i]!.userId === userId) s.uploadLog.splice(i, 1);
  // Filed reports keep their content but drop the reporter link and details (like delete_my_account()).
  for (const r of s.reports.values()) {
    if (r.reporterId === userId) {
      r.reporterId = null;
      r.details = "";
    }
  }
  s.profiles.delete(userId);
  s.users.delete(userId);
  return true;
}
