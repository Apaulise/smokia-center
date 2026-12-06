import "server-only";

import type { ChatsClient } from "@/lib/chats/db";
import { buildPilotHistoryExamples, HISTORY_REPLY_WINDOW, isVerifiedPilotReply, summarizePilotReplyStyle, type HistoryMessage } from "@/lib/chats/pilot-history";

const PAGE = 500;
const COLUMNS = "id,conversation_id,direction,origin,sent_by,occurred_at,body";
type Outbound = HistoryMessage & {
  conversations: { id: string; participant_name: string | null; participant_handle: string | null; tags: string[] };
};

async function readPages<T>(query: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await query(from, from + PAGE - 1);
    if (error) throw new Error("No se pudo leer el historial de entrenamiento.");
    if (data) rows.push(...data);
    if (!data || data.length < PAGE) return rows;
  }
}

export async function loadPilotHumanHistory(db: ChatsClient, accountId: string) {
  const outgoing = await readPages<Outbound>((from, to) =>
    db.from("messages")
      .select(`${COLUMNS},conversations!inner(id,participant_name,participant_handle,tags)`)
      .eq("conversations.channel_account_id", accountId)
      .eq("direction", "OUT").eq("origin", "CRM").not("sent_by", "is", null)
      .not("body", "is", null).eq("deleted", false).or("delivery_status.is.null,delivery_status.neq.failed")
      .order("occurred_at").order("id").range(from, to)
      .overrideTypes<Outbound[], { merge: false }>(),
  );
  const verified = outgoing.filter(isVerifiedPilotReply);
  const threads = [...new Map(verified.map(({ conversations }) => [conversations.id, conversations])).values()];
  const replies = new Map<string, Outbound[]>();
  for (const message of verified) {
    const group = replies.get(message.conversation_id) ?? [];
    group.push(message);
    replies.set(message.conversation_id, group);
  }

  const incoming: HistoryMessage[] = [];
  for (let i = 0; i < threads.length; i += 35) {
    const ids = threads.slice(i, i + 35).map((thread) => thread.id);
    const timestamps = ids.flatMap((id) => (replies.get(id) ?? []).map((message) => Date.parse(message.occurred_at)));
    const start = new Date(Math.min(...timestamps) - HISTORY_REPLY_WINDOW).toISOString();
    const end = new Date(Math.max(...timestamps)).toISOString();
    incoming.push(...await readPages((from, to) => db.from("messages").select(COLUMNS)
      .in("conversation_id", ids).eq("direction", "IN").eq("deleted", false)
      .gte("occurred_at", start).lte("occurred_at", end)
      .order("occurred_at").order("id").range(from, to)));
  }

  return {
    replies: verified.length,
    conversations: threads.length,
    examples: buildPilotHistoryExamples(threads, [...incoming, ...verified]),
    style: summarizePilotReplyStyle(verified),
  };
}

type History = Awaited<ReturnType<typeof loadPilotHumanHistory>>;
const snapshots = new Map<string, { expires: number; value: Promise<History> }>();

export function readPilotHumanHistory(db: ChatsClient, accountId: string, userId: string) {
  const key = `${accountId}/${userId}`;
  const now = Date.now();
  const cached = snapshots.get(key);
  if (cached && cached.expires > now) return cached.value;
  for (const [scope, entry] of snapshots) {
    if (entry.expires <= now) snapshots.delete(scope);
  }
  const value = loadPilotHumanHistory(db, accountId).catch((error: unknown) => {
    if (snapshots.get(key)?.value === value) snapshots.delete(key);
    throw error;
  });
  snapshots.set(key, { expires: now + 5 * 60 * 1000, value });
  return value;
}
