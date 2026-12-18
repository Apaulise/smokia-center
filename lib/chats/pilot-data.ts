import "server-only";

import { asChats, type ChatsClient } from "@/lib/chats/db";
import { readAttachments } from "@/lib/chats/format";
import { pilotUnattendedInbound, type PilotSignals } from "@/lib/chats/pilot";
import { matchesNewChatCutoff } from "@/lib/chats/pilot-hosted";
import { isZernioAutomationReply, listMessagePage } from "@/lib/chats/zernio";
import { decrypt } from "@/lib/crypto";
import { hasIntervention } from "@/lib/openbot/intervention";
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
const CANDIDATE_COLUMNS = "id,created_at,tags,last_message_at,last_inbound_at,follow_up_at,messages(id,direction,origin,body,occurred_at),first_message:messages(occurred_at)";
const AUTOMATION_COLUMNS = "automated_messages:messages(occurred_at),completed_runs:automation_runs(id)";

export async function readPilotCandidates(
  db: ChatsClient, accountId: string, chatIds: string[], now: number, newChatsFrom?: string, cursor?: string,
) {
  let query = db.from("conversations")
    .select(newChatsFrom ? `${CANDIDATE_COLUMNS},${AUTOMATION_COLUMNS}` : CANDIDATE_COLUMNS)
    .eq("channel_account_id", accountId).eq("channel", "INSTAGRAM").eq("status", "ACTIVA")
    .gte("last_inbound_at", new Date(now - 24 * 60 * 60 * 1000).toISOString())
    .eq("messages.deleted", false)
    .or("delivery_status.is.null,delivery_status.neq.failed", { referencedTable: "messages" })
    .order("occurred_at", { referencedTable: "messages", ascending: false })
    .order("id", { referencedTable: "messages", ascending: false }).limit(8, { referencedTable: "messages" })
    .order("occurred_at", { referencedTable: "first_message" }).limit(1, { referencedTable: "first_message" });
  if (newChatsFrom) {
    query = query.gte("created_at", newChatsFrom)
      .eq("automated_messages.direction", "OUT").eq("automated_messages.origin", "AUTOMATIZACION")
      .eq("automated_messages.deleted", false).gte("automated_messages.occurred_at", newChatsFrom)
      .or("delivery_status.is.null,delivery_status.neq.failed", { referencedTable: "automated_messages" })
      .order("occurred_at", { referencedTable: "automated_messages" }).limit(1, { referencedTable: "automated_messages" })
      .eq("completed_runs.status", "completed").gte("completed_runs.finished_at", newChatsFrom)
      .limit(1, { referencedTable: "completed_runs" })
      .or("automated_messages.not.is.null,completed_runs.not.is.null")
      .order("id").limit(CANDIDATE_PAGE_SIZE);
    if (cursor) query = query.gt("id", cursor);
  } else {
    query = query.in("id", chatIds);
  }
  const { data, error } = await query.overrideTypes<(PilotSignals & {
    id: string; created_at: string; messages: CandidateMessage[]; first_message: { occurred_at: string }[];
    automated_messages?: { occurred_at: string }[]; completed_runs?: { id: string }[];
  })[], { merge: false }>();
  return {
    error,
    nextCursor: newChatsFrom && data?.length === CANDIDATE_PAGE_SIZE ? data.at(-1)!.id : null,
    candidates: (data ?? []).flatMap(({ messages, first_message, automated_messages, completed_runs, ...chat }) => {
      if (hasIntervention(chat.tags)) return [];
      if (newChatsFrom && !matchesNewChatCutoff(newChatsFrom, chat.created_at, first_message[0]?.occurred_at)) return [];
      const turn = pilotUnattendedInbound(chat, [...messages].reverse(), now);
      if (!turn) return [];
      if (newChatsFrom && !completed_runs?.length
        && !(Date.parse(automated_messages?.[0]?.occurred_at ?? "") <= Date.parse(turn.inbound.occurred_at))) return [];
      return [{ chatId: chat.id, messageId: turn.inbound.id, inboundAt: turn.inbound.occurred_at }];
    }),
  };
}

export async function checkNewAutomatedConversation(
  db: ChatsClient, account: { id: string; zernio_account_id: string },
  chat: { id: string; created_at: string; zernio_conversation_id: string }, cutoff: string, inboundAt: string,
): Promise<"eligible" | "excluded" | "unavailable"> {
  const [first, run] = await Promise.all([
    db.from("messages").select("occurred_at").eq("conversation_id", chat.id).order("occurred_at").limit(1).maybeSingle(),
    db.from("automation_runs").select("id").eq("conversation_id", chat.id).eq("status", "completed")
      .gte("finished_at", cutoff).limit(1).maybeSingle(),
  ]);
  if (first.error || run.error) return "unavailable";
  if (!matchesNewChatCutoff(cutoff, chat.created_at, first.data?.occurred_at)) return "excluded";

  // El primer mensaje del CRM puede ser reciente si un hilo antiguo todavía no se importó.
  const { data: secret } = await db.from("channel_secrets").select("api_key_encrypted")
    .eq("channel_account_id", account.id).maybeSingle();
  if (!secret) return "unavailable";
  try {
    const key = decrypt(secret.api_key_encrypted);
    const seenCursors = new Set<string>();
    let cursor: string | undefined;
    do {
      const page = await listMessagePage(key, chat.zernio_conversation_id, {
        accountId: account.zernio_account_id, limit: run.data ? 1 : 100, sortOrder: "asc", cursor,
      });
      if (cursor === undefined) {
        const oldest = page.messages[0];
        if (!oldest || !(oldest.sentAt ?? oldest.createdAt)) return "unavailable";
        if (!matchesNewChatCutoff(cutoff, chat.created_at, oldest.sentAt ?? oldest.createdAt)) return "excluded";
        if (run.data) return "eligible";
      }
      if (page.messages.some((message) => isZernioAutomationReply(message, cutoff, inboundAt))) return "eligible";
      if (page.messages.some((message) => Date.parse(message.sentAt ?? message.createdAt ?? "") > Date.parse(inboundAt))) {
        return "excluded";
      }
      cursor = page.nextCursor ?? undefined;
      if (cursor && seenCursors.has(cursor)) return "unavailable";
      if (cursor) seenCursors.add(cursor);
    } while (cursor);
    return "excluded";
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
