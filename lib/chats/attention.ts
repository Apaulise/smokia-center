import type { ChatAssistantReview } from "@/lib/chats/db";
import { OPEN_WINDOW_MS } from "@/lib/chats/window";

const HOUR = 60 * 60 * 1000;
export const ATTENTION_PERIODS = { "7d": 7, "30d": 30, "90d": 90 } as const;
export type AttentionPeriod = keyof typeof ATTENTION_PERIODS;

export type AssistantSummary = Pick<ChatAssistantReview, "source_at" | "tags" | "follow_up_at" | "decision">;
export type AssistantResult = Pick<ChatAssistantReview, "source_at" | "tags" | "follow_up_at" | "decision" | "reason" | "draft">;
type ReviewedConversation = {
  last_message_at: string | null;
  assistant?: AssistantSummary | null;
};

export function sameMessageDate(first: string | null, second: string | null) {
  return Boolean(first && second && Date.parse(first) === Date.parse(second));
}

export function currentAssistant<T extends AssistantSummary>(review: T | null | undefined, lastMessageAt: string | null): T | null {
  return review?.decision && sameMessageDate(review.source_at, lastMessageAt) ? review : null;
}

export function attentionTags(item: ReviewedConversation & { tags: string[] }): string[] {
  return [...new Set([...(item.tags ?? []), ...(currentAssistant(item.assistant, item.last_message_at)?.tags ?? [])]
    .map((tag) => {
      const name = tag.trim().toLowerCase();
      if (name === "curiosos") return "curioso";
      return ["agenda", "negocio", "curioso", "seguimiento"].includes(name) ? name : tag;
    }))];
}

/** Recordatorio interno después de una respuesta, con margen para escribir antes de 24 h. */
export function suggestedFollowUpAt(lastOutbound: string, lastInbound: string): string | null {
  const outbound = Date.parse(lastOutbound);
  const inbound = Date.parse(lastInbound);
  const latest = inbound + OPEN_WINDOW_MS - 2 * HOUR;
  if (!Number.isFinite(outbound) || !Number.isFinite(inbound) || outbound < inbound || latest < outbound + HOUR) return null;
  return new Date(Math.min(outbound + 12 * HOUR, latest)).toISOString();
}

export function automaticFollowUpDue(item: ReviewedConversation, now: number) {
  const at = currentAssistant(item.assistant, item.last_message_at)?.follow_up_at;
  return Boolean(at && Date.parse(at) <= now);
}
