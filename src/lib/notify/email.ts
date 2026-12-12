import "server-only";
import { getBackendMode, hasSupabaseSecretKey } from "../backend";
import { createSupabaseAdminClient } from "../supabase/admin";
import { sendWithResend } from "../inquiries/mailer";
import type { CommissionNotifier } from "../commissions/service";

const DEFAULT_FROM = "AUXDROP <inquiries@auxdrop.com>";

/**
 * Emails a user by id (Resend). Addresses are looked up on the server with the
 * secret key and never returned to the browser. A no-op without RESEND_API_KEY
 * or outside Supabase mode: the in-app pages are the record either way.
 */
export function createEmailNotifier(): CommissionNotifier {
  return {
    async notify({ toUserId, replyToUserId, subject, text }) {
      const apiKey = process.env.RESEND_API_KEY?.trim();
      if (getBackendMode() !== "supabase" || !apiKey || !hasSupabaseSecretKey()) return;
      const admin = createSupabaseAdminClient();
      const to = (await admin.auth.admin.getUserById(toUserId)).data.user?.email;
      if (!to) return;
      const replyTo = replyToUserId ? (await admin.auth.admin.getUserById(replyToUserId)).data.user?.email : undefined;
      await sendWithResend(apiKey, {
        from: process.env.INQUIRY_EMAIL_FROM?.trim() || DEFAULT_FROM,
        to,
        // No Reply-To for status updates: replies would otherwise go back to the recipient.
        replyTo,
        subject: subject.slice(0, 200),
        text,
      });
    },
  };
}
