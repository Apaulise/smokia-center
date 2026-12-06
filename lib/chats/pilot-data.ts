import "server-only";

import { asChats, type ChatsClient } from "@/lib/chats/db";
import { readAttachments } from "@/lib/chats/format";
import { pilotUnattendedInbound, type PilotSignals } from "@/lib/chats/pilot";
import { createClient } from "@/lib/supabase/server";

const CHAT_COLUMNS = "id, participant_name, participant_handle, last_message_at, last_message_preview, last_inbound_at, tags, follow_up_at, source_automation_id";
const MESSAGE_COLUMNS = "id, direction, origin, body, occurred_at, attachments";

export type PilotConversation = PilotSignals & {
  id: string;
  participant_name: string | null;
  participant_handle: string | null;
  last_message_preview: string | null;
  source_automation_id: string | null;
};

export type PilotMessage = {
  id: string;
  direction: "IN" | "OUT";
  origin: string;
  body: string | null;
  occurred_at: string;
  attachmentTypes: string[];
};

export async function readPilotResource(db: ChatsClient, accountId: string, automationId: string | null) {
  if (!automationId) return null;
  const { data } = await db.from("content_automations").select("stage, resource_title")
    .eq("channel_account_id", accountId).eq("id", automationId).maybeSingle();
  return data?.resource_title ? { stage: data.stage, title: data.resource_title } : null;
}

export async function getPilotConnection() {
  const refreshedAt = Date.now();
  const db = asChats(await createClient());
  const handle = process.env.CHAT_PILOT_INSTAGRAM_HANDLE;
  if (!handle) return { db, account: null, error: true, refreshedAt };
  const { data: account, error } = await db.from("channel_accounts")
    .select("id, handle")
    .eq("channel", "INSTAGRAM").eq("status", "ACTIVA").eq("handle", handle).maybeSingle();
  return { db, account, error: Boolean(error), refreshedAt };
}

export function pilotConversations(db: ChatsClient, accountId: string) {
  return db.from("conversations").select(CHAT_COLUMNS)
    .eq("channel_account_id", accountId).eq("channel", "INSTAGRAM").eq("status", "ACTIVA");
}

type CandidateMessage = Pick<PilotMessage, "id" | "direction" | "origin" | "body" | "occurred_at">;

export async function readPilotCandidates(db: ChatsClient, accountId: string, chatIds: string[], now: number) {
  const { data, error } = await db.from("conversations")
    .select("id,tags,last_message_at,last_inbound_at,follow_up_at,messages(id,direction,origin,body,occurred_at)")
    .eq("channel_account_id", accountId).eq("channel", "INSTAGRAM").eq("status", "ACTIVA").in("id", chatIds)
    .gte("last_inbound_at", new Date(now - 24 * 60 * 60 * 1000).toISOString())
    .eq("messages.deleted", false)
    .or("delivery_status.is.null,delivery_status.neq.failed", { referencedTable: "messages" })
    .order("occurred_at", { referencedTable: "messages", ascending: false })
    .order("id", { referencedTable: "messages", ascending: false }).limit(8, { referencedTable: "messages" })
    .overrideTypes<(PilotSignals & { id: string; messages: CandidateMessage[] })[], { merge: false }>();
  return {
    error,
    candidates: (data ?? []).flatMap(({ messages, ...chat }) => {
      const turn = pilotUnattendedInbound(chat, [...messages].reverse(), now);
      return turn ? [{ chatId: chat.id, messageId: turn.inbound.id, inboundAt: turn.inbound.occurred_at }] : [];
    }),
  };
}

export async function readPilotMessages(db: ChatsClient, conversationId: string, limit: number) {
  const { data, error } = await db.from("messages").select(MESSAGE_COLUMNS)
    .eq("conversation_id", conversationId).eq("deleted", false)
    .or("delivery_status.is.null,delivery_status.neq.failed")
    .order("occurred_at", { ascending: false }).order("id", { ascending: false }).limit(limit);
  const messages: PilotMessage[] = (data ?? []).map(({ attachments, ...message }) => ({
    ...message,
    attachmentTypes: readAttachments(attachments).map((attachment) => attachment.type),
  })).reverse();
  return { messages, error: Boolean(error) };
}
