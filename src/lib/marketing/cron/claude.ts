import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { CLAUDE_DRAFT_MODEL } from "./config";

/**
 * Optional Claude-written outreach draft (MARKETING_CLAUDE_DRAFTS=1 + ANTHROPIC_API_KEY).
 * Returns null on a refusal, an error, or empty text; the caller then stores the
 * template. Whatever comes back still has to pass finalizeDraft() before it is saved.
 */
export async function claudeDraft(prompt: string, apiKey = process.env.ANTHROPIC_API_KEY): Promise<string | null> {
  if (!apiKey) return null;
  const client = new Anthropic({ apiKey, timeout: 45_000, maxRetries: 1 });
  try {
    const res = await client.beta.messages.create({
      model: CLAUDE_DRAFT_MODEL,
      max_tokens: 4000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low" },
      messages: [{ role: "user", content: prompt }],
    });
    if (res.stop_reason === "refusal") return null;
    const text = res.content
      .map((b) => (b.type === "text" ? b.text : ""))
      .join("\n")
      .trim();
    return text || null;
  } catch (e) {
    if (e instanceof Anthropic.APIError) console.error(`[cron] Claude draft failed (${e.status ?? "network"}):`, e.message);
    else console.error("[cron] Claude draft failed:", (e as Error).message);
    return null;
  }
}
