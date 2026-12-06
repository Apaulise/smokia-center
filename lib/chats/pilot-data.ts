import "server-only";

import { asChats, type ChatsClient } from "@/lib/chats/db";
import { readAttachments } from "@/lib/chats/format";
import { pilotUnattendedInbound, type PilotSignals } from "@/lib/chats/pilot";
import { matchesNewChatCutoff } from "@/lib/chats/pilot-hosted";
import { listMessages } from "@/lib/chats/zernio";
import { decrypt } from "@/lib/crypto";
import { createClient } from "@/lib/supabase/server";

const CHAT_COLUMNS = "id, participant_name, participant_handle, last_message_at, last_message_preview, last_inbound_at, tags, follow_up_at, source_automation_id, created_at, zernio_conversation_id";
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

const CANDIDATE_PAGE_SIZE = 100;

export async function readPilotCandidates(
  db: ChatsClient, accountId: string, chatIds: string[], now: number, newChatsFrom?: string, cursor?: string,
) {
  let query = db.from("conversations")
    .select("id,created_at,tags,last_message_at,last_inbound_at,follow_up_at,messages(id,direction,origin,body,occurred_at),first_message:messages(occurred_at)")
    .eq("channel_account_id", accountId).eq("channel", "INSTAGRAM").eq("status", "ACTIVA")
    .gte("last_inbound_at", new Date(now - 24 * 60 * 60 * 1000).toISOString())
    .eq("messages.deleted", false)
    .or("delivery_status.is.null,delivery_status.neq.failed", { referencedTable: "messages" })
    .order("occurred_at", { referencedTable: "messages", ascending: false })
    .order("id", { referencedTable: "messages", ascending: false }).limit(8, { referencedTable: "messages" })
    .order("occurred_at", { referencedTable: "first_message" }).limit(1, { referencedTable: "first_message" });
  if (newChatsFrom) {
    query = query.gte("created_at", newChatsFrom).order("id").limit(CANDIDATE_PAGE_SIZE);
    if (cursor) query = query.gt("id", cursor);
  } else {
    query = query.in("id", chatIds);
  }
  const { data, error } = await query.overrideTypes<(PilotSignals & {
    id: string; created_at: string; messages: CandidateMessage[]; first_message: { occurred_at: string }[];
  })[], { merge: false }>();
  return {
    error,
    nextCursor: newChatsFrom && data?.length === CANDIDATE_PAGE_SIZE ? data.at(-1)!.id : null,
    candidates: (data ?? []).flatMap(({ messages, first_message, ...chat }) => {
      if (newChatsFrom && !matchesNewChatCutoff(newChatsFrom, chat.created_at, first_message[0]?.occurred_at)) return [];
      const turn = pilotUnattendedInbound(chat, [...messages].reverse(), now);
      return turn ? [{ chatId: chat.id, messageId: turn.inbound.id, inboundAt: turn.inbound.occurred_at }] : [];
    }),
  };
}

export async function checkNewPilotConversation(
  db: ChatsClient, account: { id: string; zernio_account_id: string },
  chat: { id: string; created_at: string; zernio_conversation_id: string }, cutoff: string, verifyProvider: boolean,
): Promise<"new" | "prior" | "unavailable"> {
  if (Date.parse(chat.created_at) < Date.parse(cutoff)) return "prior";
  const { data, error } = await db.from("messages").select("occurred_at")
    .eq("conversation_id", chat.id).order("occurred_at").limit(1).maybeSingle();
  if (error) return "unavailable";
  if (!matchesNewChatCutoff(cutoff, chat.created_at, data?.occurred_at)) return "prior";
  if (!verifyProvider) return "new";

  // El primer mensaje del CRM puede ser reciente si un hilo antiguo todavía no se importó.
  const { data: secret } = await db.from("channel_secrets").select("api_key_encrypted")
    .eq("channel_account_id", account.id).maybeSingle();
  if (!secret) return "unavailable";
  try {
    const [oldest] = await listMessages(decrypt(secret.api_key_encrypted), chat.zernio_conversation_id, {
      accountId: account.zernio_account_id, limit: 1, sortOrder: "asc",
    });
    if (!oldest || !(oldest.sentAt ?? oldest.createdAt)) return "unavailable";
    return matchesNewChatCutoff(cutoff, chat.created_at, oldest.sentAt ?? oldest.createdAt) ? "new" : "prior";
  } catch {
    return "unavailable";
  }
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
