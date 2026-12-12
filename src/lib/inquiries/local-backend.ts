/** In-memory InquiryBackend (local demo + tests). Mirrors check_inquiry() and the inquiry RLS. */
import { randomUUID } from "node:crypto";
import { limiter } from "../rate-limit";
import { isLocallyHidden, localStore } from "../local/store";
import { getLocalCreatorProfiles } from "../projects/local-source";
import { getLocalPackDetails } from "../packs/local-source";
import type { Inquiry } from "../types";
import type { InquiryBackend } from "./service";
import { isLocalStudio } from "../studio/local-backend";
import { inquiryDailyLimit } from "../studio/plan";

const DAY = 24 * 3600 * 1000;

export function createLocalInquiryBackend(userId: string): InquiryBackend {
  const s = localStore();
  const profiles = () => new Map(getLocalCreatorProfiles(true).map((p) => [p.id, p]));
  const toInquiry = (id: string, showReplyEmail: boolean): Inquiry | null => {
    const i = s.inquiries.get(id);
    if (!i) return null;
    const ps = profiles();
    const who = (pid: string) => {
      const p = ps.get(pid);
      return p ? { id: p.id, username: p.username, displayName: p.displayName } : { id: "", username: "", displayName: "Deleted account" };
    };
    const pack = i.packId ? getLocalPackDetails(true).find((p) => p.id === i.packId) : null;
    return {
      id: i.id,
      kind: i.kind,
      subject: i.subject,
      message: i.message,
      studioName: i.studioName,
      projectUrl: i.projectUrl,
      replyEmail: showReplyEmail ? i.replyEmail : "",
      emailStatus: i.emailStatus,
      readAt: i.readAt,
      createdAt: i.createdAt,
      sender: who(i.senderId),
      recipient: who(i.recipientId),
      pack: pack ? { slug: pack.slug, title: pack.title } : null,
    };
  };
  const list = (pred: (r: { senderId: string; recipientId: string }) => boolean, show: boolean) =>
    [...s.inquiries.values()]
      .filter(pred)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((i) => toInquiry(i.id, show))
      .filter((x): x is Inquiry => !!x);

  return {
    userId,
    checkRateLimit: () => limiter(isLocalStudio(userId) ? "inquiryStudio" : "inquiry").check(`inquiry:${userId}`).allowed,
    dailyLimit: async () => inquiryDailyLimit(isLocalStudio(userId)),
    async findRecipient(username) {
      const p = getLocalCreatorProfiles(true).find((c) => c.username === username);
      return p ? { id: p.id, username: p.username, displayName: p.displayName, openToWork: p.openToWork } : null;
    },
    async findPack(slug) {
      const p = getLocalPackDetails(true).find((x) => x.slug === slug);
      return p ? { id: p.id, creatorId: p.creator.id, slug: p.slug, title: p.title } : null;
    },
    async insertInquiry(row) {
      const recipient = profiles().get(row.recipient_id);
      if (!recipient || isLocallyHidden("profile", recipient.id)) return { ok: false, error: "Creator not found." };
      if (row.recipient_id === userId) return { ok: false, error: "You can't send an inquiry to yourself." };
      if (row.pack_id && !getLocalPackDetails(true).some((p) => p.id === row.pack_id && p.creator.id === row.recipient_id)) {
        return { ok: false, error: "Pack not found." };
      }
      if ((!recipient.openToWork && !row.pack_id) || s.inquiryBlocks.has(`${row.recipient_id}:${userId}`)) {
        return { ok: false, error: "This creator isn't taking inquiries right now." };
      }
      const since = Date.now() - DAY;
      const mine = [...s.inquiries.values()].filter((i) => i.senderId === userId && Date.parse(i.createdAt) > since);
      const limit = inquiryDailyLimit(isLocalStudio(userId));
      if (mine.length >= limit) return { ok: false, error: `You've sent ${limit} inquiries today. Try again tomorrow.` };
      if (mine.filter((i) => i.recipientId === row.recipient_id).length >= 2) {
        return { ok: false, error: "You've already contacted this creator twice today. Wait for their reply." };
      }
      const id = randomUUID();
      const replyEmail = s.users.get(userId)?.email ?? "";
      s.inquiries.set(id, {
        id,
        senderId: userId,
        recipientId: row.recipient_id,
        packId: row.pack_id,
        kind: row.kind,
        studioName: row.studio_name,
        projectUrl: row.project_url,
        subject: row.subject,
        message: row.message,
        replyEmail,
        emailStatus: "pending",
        readAt: null,
        createdAt: new Date().toISOString(),
      });
      return { ok: true, id, replyEmail };
    },
    async listReceived() {
      return list((i) => i.recipientId === userId, true);
    },
    async listSent() {
      return list((i) => i.senderId === userId, false);
    },
    async markRead(id) {
      const i = s.inquiries.get(id);
      if (!i || i.recipientId !== userId) return { ok: false, error: "Couldn't update the inquiry." };
      i.readAt ??= new Date().toISOString();
      return { ok: true };
    },
    async deleteReceived(id) {
      const i = s.inquiries.get(id);
      if (!i || i.recipientId !== userId) return { ok: false, error: "Couldn't delete the inquiry." };
      s.inquiries.delete(id);
      return { ok: true };
    },
    async block(senderId) {
      if (senderId === userId) return { ok: false, error: "You can't block yourself." };
      s.inquiryBlocks.add(`${userId}:${senderId}`);
      return { ok: true };
    },
    async unblock(senderId) {
      s.inquiryBlocks.delete(`${userId}:${senderId}`);
      return { ok: true };
    },
    async listBlocked() {
      const ps = profiles();
      return [...s.inquiryBlocks]
        .filter((k) => k.startsWith(`${userId}:`))
        .map((k) => ps.get(k.split(":")[1]!))
        .filter((p): p is NonNullable<typeof p> => !!p)
        .map((p) => ({ id: p.id, username: p.username, displayName: p.displayName }));
    },
  };
}
