import { sortItems } from "@/lib/chats/inbox";
import type { ConversationListItem, ConversationScope, InboxList } from "@/lib/chats/queries";

type Row = ConversationListItem;
export function reconcileRow(old: Row | undefined, incoming: Row, seen?: string): Row {
  let next = incoming;
  if (old) {
    if (Date.parse(old.updated_at ?? "") > Date.parse(incoming.updated_at ?? "") ||
        (old.last_message_at && (!incoming.last_message_at || Date.parse(old.last_message_at) > Date.parse(incoming.last_message_at)))) {
      next = old;
    } else if (old.tags_synced_at && (!incoming.tags_synced_at || Date.parse(old.tags_synced_at) > Date.parse(incoming.tags_synced_at))) {
      next = { ...incoming, tags: old.tags, tags_synced_at: old.tags_synced_at };
    }
  }
  return seen && next.unread_count && next.last_inbound_at && Date.parse(next.last_inbound_at) <= Date.parse(seen)
    ? { ...next, unread_count: 0 } : next;
}

export function reconcileList(current: Row[], list: InboxList, scope: ConversationScope, seen: Map<string, string>, raced: boolean) {
  if (list.delta && !list.items.length) return current;
  const existing = new Map(current.map(row => [row.id, row]));
  const next = list.delta || raced ? new Map(existing) : new Map<string, Row>();
  const status = scope === "archivadas" ? "ARCHIVADA" : "ACTIVA";
  for (const row of list.items) {
    const item = reconcileRow(existing.get(row.id), row, seen.get(row.id));
    if (item.status === status) next.set(item.id, item);
    else next.delete(item.id);
  }
  return sortItems([...next.values()]);
}
