import type { PilotDelivery } from "@/lib/chats/pilot";

export function handoffReason(delivery: PilotDelivery, meetingEvidence: string | null | undefined) {
  if (delivery === "sent" || delivery === "waiting_for_team") return null;
  if (meetingEvidence) return "meeting";
  if (delivery === "delivery_unconfirmed") return "unconfirmed";
  return delivery === "handoff" ? "review" : null;
}

export type AttentionKind = NonNullable<ReturnType<typeof handoffReason>>;
export const attentionFilters = ["pendientes", "sin-responsable", "mios", "resueltos"] as const;
export type AttentionFilter = typeof attentionFilters[number];
export const attentionTags = ["negocio", "agenda", "curioso", "seguimiento", "intervenir", "no_agenda"] as const;
export type AttentionTag = typeof attentionTags[number];
export type AttentionChange = "take" | "release" | "resolve";

export type AttentionCase = {
  id: string;
  conversation_id: string;
  kind: AttentionKind;
  reason: string;
  draft: string | null;
  tags: string[];
  claimed_by: string | null;
  resolved_by: string | null;
  resolved_at: string | null;
  source_at: string;
  conversation: { participant_handle: string | null; participant_name: string | null; last_message_preview: string | null };
  source_message: { body: string | null; deleted: boolean } | null;
};
