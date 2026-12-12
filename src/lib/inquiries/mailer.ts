import "server-only";
import { getBackendMode, hasSupabaseSecretKey } from "../backend";
import { getSiteUrl } from "../env";
import { createSupabaseAdminClient } from "../supabase/admin";
import { localStore } from "../local/store";
import { INQUIRY_KIND_LABELS, type InquiryEmailStatus } from "../types";
import { inquiryEmailText, type InquiryMailer } from "./service";

const DEFAULT_FROM = "AUXDROP <inquiries@auxdrop.com>";

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/**
 * POSTs to Resend's REST API. Returns 'sent' or 'failed', never throws: an
 * unverified domain (403), rate limit (429), or network timeout only means the
 * email didn't go out; the message is still in the recipient's AUXDROP inbox.
 */
export async function sendWithResend(
  apiKey: string,
  mail: { from: string; to: string; replyTo?: string; subject: string; text: string },
  fetchImpl: typeof fetch = fetch,
): Promise<InquiryEmailStatus> {
  let res: Response;
  try {
    res = await fetchImpl("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: mail.from,
      to: [mail.to],
      ...(mail.replyTo ? { reply_to: mail.replyTo } : {}),
      subject: mail.subject,
      text: mail.text,
      html: `<pre style="font-family:system-ui,sans-serif;white-space:pre-wrap">${escapeHtml(mail.text)}</pre>`,
    }),
    signal: AbortSignal.timeout(10_000),
    });
  } catch (e) {
    console.error("[email] Resend unreachable:", e instanceof Error ? e.message : e);
    return "failed";
  }
  if (!res.ok) {
    console.error("[inquiry] Resend rejected the email:", res.status, (await res.text().catch(() => "")).slice(0, 300));
    return "failed";
  }
  return "sent";
}

/**
 * Supabase mode: looks up the creator's account email with the secret key,
 * sends through Resend (RESEND_API_KEY), and records email_status. Without
 * those keys the inquiry still lands in the creator's AUXDROP inbox.
 */
export function createInquiryMailer(): InquiryMailer {
  return {
    async deliver({ inquiryId, recipient, sender, replyEmail, row, pack }) {
      const apiKey = process.env.RESEND_API_KEY?.trim();
      const mode = getBackendMode();
      let status: InquiryEmailStatus = "not_configured";
      if (mode === "supabase" && apiKey && hasSupabaseSecretKey()) {
        const admin = createSupabaseAdminClient();
        const { data } = await admin.auth.admin.getUserById(recipient.id);
        const to = data.user?.email;
        status = to
          ? await sendWithResend(apiKey, {
              from: process.env.INQUIRY_EMAIL_FROM?.trim() || DEFAULT_FROM,
              to,
              replyTo: replyEmail,
              subject: `[AUXDROP] ${row.subject}`,
              text: inquiryEmailText({ siteUrl: getSiteUrl(), sender, replyEmail, row, pack, kindLabel: INQUIRY_KIND_LABELS[row.kind] }),
            }).catch(() => "failed" as const)
          : "failed";
        await admin.from("inquiries").update({ email_status: status }).eq("id", inquiryId);
      } else if (mode === "local") {
        const i = localStore().inquiries.get(inquiryId);
        if (i) i.emailStatus = status;
      } else if (mode === "supabase" && hasSupabaseSecretKey()) {
        await createSupabaseAdminClient().from("inquiries").update({ email_status: status }).eq("id", inquiryId);
      }
      return status;
    },
  };
}
