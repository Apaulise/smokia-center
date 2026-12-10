import { attentionTags } from "@/lib/chats/attention";
import { awaitingReply, conversationFollowUpDue, openWindowLeft } from "@/lib/chats/inbox";
import type { ConversationListItem } from "@/lib/chats/queries";

const highIntentTags = ["agenda", "lead-calificado", "lead_calificado"];

export function rankAgencyDms(items: ConversationListItem[], now: number) {
  return items.flatMap((item) => {
    if (item.channel !== "INSTAGRAM" || item.status !== "ACTIVA") return [];
    const waiting = awaitingReply(item);
    const followUp = conversationFollowUpDue(item, now);
    if (!waiting && !followUp) return [];
    const tags = attentionTags(item).map((tag) => tag.toLowerCase());
    const windowMs = openWindowLeft(item.last_inbound_at, now);
    const hasMeetingSignal = tags.some((tag) => highIntentTags.includes(tag));
    const hasBusinessSignal = tags.includes("negocio");
    const priority = hasMeetingSignal ? 0 : hasBusinessSignal ? 1 : waiting ? 2 : 3;
    return [{
      id: item.id,
      name: item.participant_name || (item.participant_handle ? `@${item.participant_handle}` : "Contacto de Instagram"),
      messageAt: item.last_inbound_at ?? item.last_message_at,
      priority,
      windowMs,
      label: hasMeetingSignal ? "Posible llamada" : hasBusinessSignal ? "Señal de negocio" : waiting ? "Por responder" : "Seguimiento pendiente",
    }];
  }).sort((a, b) =>
    Number(a.windowMs === 0) - Number(b.windowMs === 0)
    || a.priority - b.priority
    || a.windowMs - b.windowMs
    || (b.messageAt ?? "").localeCompare(a.messageAt ?? ""));
}
