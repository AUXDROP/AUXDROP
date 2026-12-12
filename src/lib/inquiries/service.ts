/**
 * Studio inquiries (Stage 4), independent of the backend. Contact only: a
 * signed-in user writes to a creator who is open to work (or about one of
 * their packs); AUXDROP records it, emails the creator, and the creator
 * replies from their own inbox. No contracts, escrow, or fees.
 * The database repeats every rule (check_inquiry() trigger, RLS).
 */
import { fieldErrors } from "../auth/schemas";
import { inquirySchema } from "../validation/pack";
import type { Inquiry, InquiryEmailStatus, InquiryKind } from "../types";
import type { Result } from "../publish/service";

export interface InquiryRecipient {
  id: string;
  username: string;
  displayName: string;
  openToWork: boolean;
}

export interface InquiryRowPayload {
  recipient_id: string;
  pack_id: string | null;
  kind: InquiryKind;
  studio_name: string | null;
  project_url: string | null;
  subject: string;
  message: string;
}

export interface InquiryBackend {
  userId: string;
  /** App-level limiter (10/day, 30 for AUXDROP Studio, like the DB trigger). */
  checkRateLimit(): boolean | Promise<boolean>;
  /** The sender's daily inquiry limit (10, or 30 on AUXDROP Studio). */
  dailyLimit?(): Promise<number>;
  findRecipient(username: string): Promise<InquiryRecipient | null>;
  findPack(slug: string): Promise<{ id: string; creatorId: string; slug: string; title: string } | null>;
  insertInquiry(row: InquiryRowPayload): Promise<Result<{ id: string; replyEmail: string }>>;
  listReceived(): Promise<Inquiry[]>;
  listSent(): Promise<Inquiry[]>;
  markRead(id: string): Promise<Result<object>>;
  deleteReceived(id: string): Promise<Result<object>>;
  block(senderId: string): Promise<Result<object>>;
  unblock(senderId: string): Promise<Result<object>>;
  listBlocked(): Promise<{ id: string; username: string; displayName: string }[]>;
}

/** Delivers the email for a stored inquiry and records the outcome. */
export interface InquiryMailer {
  deliver(args: {
    inquiryId: string;
    recipient: InquiryRecipient;
    sender: { username: string; displayName: string };
    replyEmail: string;
    row: InquiryRowPayload;
    pack: { slug: string; title: string } | null;
  }): Promise<InquiryEmailStatus>;
}

export async function sendInquiry(
  backend: InquiryBackend,
  mailer: InquiryMailer,
  sender: { username: string; displayName: string },
  raw: unknown,
): Promise<Result<{ emailStatus: InquiryEmailStatus }>> {
  const parsed = inquirySchema.safeParse(raw);
  if (!parsed.success) {
    const fe = fieldErrors(parsed.error);
    return { ok: false, error: Object.values(fe)[0] ?? "Check the form.", fieldErrors: fe };
  }
  const input = parsed.data;
  const recipient = await backend.findRecipient(input.recipientUsername);
  if (!recipient) return { ok: false, error: "Creator not found." };
  if (recipient.id === backend.userId) return { ok: false, error: "You can't send an inquiry to yourself." };

  let pack: { id: string; slug: string; title: string } | null = null;
  if (input.packSlug) {
    const found = await backend.findPack(input.packSlug);
    if (!found || found.creatorId !== recipient.id) return { ok: false, error: "Pack not found." };
    pack = found;
  }
  if (!recipient.openToWork && !pack) {
    return { ok: false, error: `${recipient.displayName} isn't taking inquiries right now.` };
  }
  if (!(await backend.checkRateLimit())) {
    const limit = (await backend.dailyLimit?.()) ?? 10;
    return { ok: false, error: `You've sent ${limit} inquiries today. Try again tomorrow.` };
  }

  const row: InquiryRowPayload = {
    recipient_id: recipient.id,
    pack_id: pack?.id ?? null,
    kind: input.kind,
    studio_name: input.studioName,
    project_url: input.projectUrl,
    subject: input.subject,
    message: input.message,
  };
  const inserted = await backend.insertInquiry(row);
  if (!inserted.ok) return inserted;

  let emailStatus: InquiryEmailStatus = "failed";
  try {
    emailStatus = await mailer.deliver({
      inquiryId: inserted.id,
      recipient,
      sender,
      replyEmail: inserted.replyEmail,
      row,
      pack: pack ? { slug: pack.slug, title: pack.title } : null,
    });
  } catch (e) {
    console.error("[inquiry] email failed:", e instanceof Error ? e.message : e);
  }
  return { ok: true, emailStatus };
}

/** Maps Postgres errors from the inquiry insert onto plain messages. */
export function friendlyInquiryError(message: string | undefined): string {
  const m = message ?? "";
  if (/same creator/i.test(m)) return "You've already contacted this creator twice today. Wait for their reply.";
  if (/Rate limit/i.test(m)) return `You've sent ${/at most (\d+) inquiries/.exec(m)?.[1] ?? "10"} inquiries today. Try again tomorrow.`;
  if (/not taking inquiries/i.test(m)) return "This creator isn't taking inquiries right now.";
  if (/not found/i.test(m)) return "Creator not found.";
  if (/not_to_self/i.test(m)) return "You can't send an inquiry to yourself.";
  return "Sending failed. Please try again.";
}

/** Plain-text email body (also used for the HTML version, escaped). */
export function inquiryEmailText(args: {
  siteUrl: string;
  sender: { username: string; displayName: string };
  replyEmail: string;
  row: Pick<InquiryRowPayload, "kind" | "studio_name" | "project_url" | "message">;
  pack: { slug: string; title: string } | null;
  kindLabel: string;
}): string {
  const lines = [
    `${args.sender.displayName} (@${args.sender.username}) sent you an inquiry on AUXDROP.`,
    "",
    `Type: ${args.kindLabel}`,
    args.row.studio_name ? `Studio: ${args.row.studio_name}` : null,
    args.row.project_url ? `Project: ${args.row.project_url}` : null,
    args.pack ? `About your pack: ${args.pack.title} (${args.siteUrl}/packs/${args.pack.slug})` : null,
    `Profile: ${args.siteUrl}/u/${args.sender.username}`,
    "",
    args.row.message,
    "",
    "---",
    `Reply to this email to answer them directly (it goes to ${args.replyEmail}).`,
    `All your inquiries, and a block option: ${args.siteUrl}/account/inquiries`,
    "AUXDROP only passes contact along. Agree on terms and payment directly with the sender.",
  ];
  return lines.filter((l): l is string => l !== null).join("\n");
}
