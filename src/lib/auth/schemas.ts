import { z } from "zod";

/** Matches the profiles.username CHECK constraint in the migrations. */
export const USERNAME_PATTERN = /^[a-z0-9][a-z0-9._-]{2,29}$/;

/** Handles that would collide with routes or impersonate the platform. */
export const RESERVED_USERNAMES = new Set([
  "admin", "administrator", "auxdrop", "api", "auth", "explore", "publish", "projects", "challenges",
  "creators", "settings", "account", "support", "help", "moderator", "staff", "root", "system", "null", "undefined",
]);

export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(USERNAME_PATTERN, "3–30 characters: lowercase letters, numbers, dots, dashes, or underscores, starting with a letter or number")
  .refine((u) => !RESERVED_USERNAMES.has(u), "That username is reserved");

export const emailSchema = z.string().trim().toLowerCase().email("Enter a valid email address").max(254);

export const passwordSchema = z
  .string()
  .min(8, "Use at least 8 characters")
  .max(72, "Use 72 characters or fewer");

export const signInSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Enter your password").max(72),
});
export type SignInInput = z.infer<typeof signInSchema>;

export const signUpSchema = z.object({
  displayName: z.string().trim().min(1, "Add a display name").max(60),
  username: usernameSchema,
  email: emailSchema,
  password: passwordSchema,
});
export type SignUpInput = z.infer<typeof signUpSchema>;

/** Flattens Zod issues into { field: firstMessage } for inline form errors. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "_form";
    if (!(key in out)) out[key] = issue.message;
  }
  return out;
}
