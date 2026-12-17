import { currentAssistant, type AssistantSummary } from "@/lib/chats/attention";
import type { ChatsClient } from "@/lib/chats/db";
import { sortItems } from "@/lib/chats/inbox";
import { readById } from "@/lib/chats/pages";
import type { ConversationListItem, ConversationScope, InboxList } from "@/lib/chats/queries";

const base = "id,owner_id,channel_account_id,channel,participant_handle,participant_name,participant_picture,lead_id,status,last_message_at,last_message_preview,last_inbound_at,unread_count,thread_owner,lead:leads(name,status)";
const extras = ",tags,follow_up_at,follow_up_note,source_automation_id";
const assistant = ",review:chat_assistant_reviews(source_at,decision,tags,follow_up_at),account:channel_accounts(chat_assistant_enabled)";
type IndexRow = ConversationListItem & {
  lead: { name: string; status: string } | null;
  account?: { chat_assistant_enabled: boolean };
  review?: AssistantSummary | null;
};

// Índice de toda la bandeja visible por RLS. Los perfiles e historiales se piden al abrir el hilo.
// Las relaciones embebidas evitan enviar miles de UUID en la URL de PostgREST.
export async function readInboxIndex(db: ChatsClient, scope: ConversationScope): Promise<InboxList> {
  let level = 2;
  try {
    const items = await readById<ConversationListItem>(async (cursor, size) => {
      for (;;) {
        const columns = base + (level ? extras : "") + (level === 2 ? assistant : "");
        let query = db.from("conversations").select(columns)
          .eq("status", scope === "archivadas" ? "ARCHIVADA" : "ACTIVA").order("id").limit(size);
        if (cursor) query = query.gt("id", cursor);
        const { data, error } = await query.overrideTypes<IndexRow[], { merge: false }>();
        if (!error) return data.map(({ lead, account, review, ...row }) => ({
          ...row, tags: row.tags ?? [], follow_up_at: row.follow_up_at ?? null,
          source_automation_id: row.source_automation_id ?? null, follow_up_note: row.follow_up_note ?? null,
          participant_external_id: null, participant_profile: null, zernio_contact_id: null,
          lead_name: lead?.name ?? null, lead_status: lead?.status ?? null,
          assistant: account?.chat_assistant_enabled ? currentAssistant(review, row.last_message_at) : null,
        }));
        if (cursor || !level || !["42703", "PGRST200", "PGRST204", "PGRST205"].includes(error.code)) throw error;
        level--;
      }
    });
    return { items: sortItems(items), extrasReady: level > 0, incomplete: false };
  } catch {
    return { items: [], extrasReady: level > 0, incomplete: true };
  }
}
