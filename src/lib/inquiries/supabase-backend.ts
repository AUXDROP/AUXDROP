import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { limiter } from "../rate-limit";
import { inquiryDailyLimit } from "../studio/plan";
import { INQUIRY_KINDS, type Inquiry, type InquiryEmailStatus, type InquiryKind } from "../types";
import { friendlyInquiryError, type InquiryBackend } from "./service";

const COLUMNS = `id, kind, subject, message, studio_name, project_url, reply_email, email_status, read_at, created_at,
  sender:profiles!inquiries_sender_id_fkey ( id, username, display_name ),
  recipient:profiles!inquiries_recipient_id_fkey ( id, username, display_name ),
  pack:packs ( slug, title )`;

interface Row {
  id: string;
  kind: string;
  subject: string;
  message: string;
  studio_name: string | null;
  project_url: string | null;
  reply_email: string;
  email_status: InquiryEmailStatus;
  read_at: string | null;
  created_at: string;
  sender: { id: string; username: string; display_name: string } | null;
  recipient: { id: string; username: string; display_name: string } | null;
  pack: { slug: string; title: string } | null;
}

const person = (p: Row["sender"]) =>
  p ? { id: p.id, username: p.username, displayName: p.display_name } : { id: "", username: "", displayName: "Deleted account" };

export function rowToInquiry(r: Row, showReplyEmail: boolean): Inquiry {
  return {
    id: r.id,
    kind: (INQUIRY_KINDS as readonly string[]).includes(r.kind) ? (r.kind as InquiryKind) : "question",
    subject: r.subject,
    message: r.message,
    studioName: r.studio_name,
    projectUrl: r.project_url,
    replyEmail: showReplyEmail ? r.reply_email : "",
    emailStatus: r.email_status,
    readAt: r.read_at,
    createdAt: r.created_at,
    sender: person(r.sender),
    recipient: person(r.recipient),
    pack: r.pack,
  };
}

/** Supabase InquiryBackend: runs as the signed-in user (RLS + check_inquiry() apply). */
export function createSupabaseInquiryBackend(client: SupabaseClient, userId: string): InquiryBackend {
  let studio: Promise<boolean> | null = null;
  const isStudio = () =>
    (studio ??= Promise.resolve(client.rpc("is_studio", { p_user_id: userId })).then((r) => r.data === true, () => false));
  return {
    userId,
    checkRateLimit: async () => limiter((await isStudio()) ? "inquiryStudio" : "inquiry").check(`inquiry:${userId}`).allowed,
    dailyLimit: async () => inquiryDailyLimit(await isStudio()),
    async findRecipient(username) {
      const { data } = await client.from("profiles").select("id, username, display_name, open_to_work").eq("username", username).maybeSingle();
      return data
        ? { id: data.id as string, username: data.username as string, displayName: data.display_name as string, openToWork: data.open_to_work === true }
        : null;
    },
    async findPack(slug) {
      const { data } = await client.from("packs").select("id, creator_id, slug, title").eq("slug", slug).eq("is_published", true).maybeSingle();
      return data ? { id: data.id as string, creatorId: data.creator_id as string, slug: data.slug as string, title: data.title as string } : null;
    },
    async insertInquiry(row) {
      const { data, error } = await client
        .from("inquiries")
        .insert({ ...row, sender_id: userId, reply_email: "set-by-trigger" })
        .select("id, reply_email")
        .single();
      if (error || !data) {
        if (error) console.error("[inquiry] insert failed:", error.message);
        return { ok: false, error: friendlyInquiryError(error?.message) };
      }
      return { ok: true, id: data.id as string, replyEmail: data.reply_email as string };
    },
    async listReceived() {
      const { data } = await client.from("inquiries").select(COLUMNS).eq("recipient_id", userId).order("created_at", { ascending: false }).limit(100);
      return ((data ?? []) as unknown as Row[]).map((r) => rowToInquiry(r, true));
    },
    async listSent() {
      const { data } = await client.from("inquiries").select(COLUMNS).eq("sender_id", userId).order("created_at", { ascending: false }).limit(100);
      return ((data ?? []) as unknown as Row[]).map((r) => rowToInquiry(r, false));
    },
    async markRead(id) {
      const { error } = await client.from("inquiries").update({ read_at: new Date().toISOString() }).eq("id", id).eq("recipient_id", userId).is("read_at", null);
      return error ? { ok: false, error: "Couldn't update the inquiry." } : { ok: true };
    },
    async deleteReceived(id) {
      const { error } = await client.from("inquiries").delete().eq("id", id).eq("recipient_id", userId);
      return error ? { ok: false, error: "Couldn't delete the inquiry." } : { ok: true };
    },
    async block(senderId) {
      if (senderId === userId) return { ok: false, error: "You can't block yourself." };
      const { error } = await client.from("inquiry_blocks").upsert({ blocker_id: userId, blocked_id: senderId }, { ignoreDuplicates: true });
      return error ? { ok: false, error: "Couldn't block this sender." } : { ok: true };
    },
    async unblock(senderId) {
      const { error } = await client.from("inquiry_blocks").delete().eq("blocker_id", userId).eq("blocked_id", senderId);
      return error ? { ok: false, error: "Couldn't unblock this sender." } : { ok: true };
    },
    async listBlocked() {
      const { data } = await client
        .from("inquiry_blocks")
        .select("blocked:profiles!inquiry_blocks_blocked_id_fkey ( id, username, display_name )")
        .eq("blocker_id", userId);
      return ((data ?? []) as unknown as { blocked: { id: string; username: string; display_name: string } | null }[])
        .filter((r) => r.blocked)
        .map((r) => ({ id: r.blocked!.id, username: r.blocked!.username, displayName: r.blocked!.display_name }));
    },
  };
}
