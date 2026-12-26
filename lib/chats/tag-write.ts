import type { ChatsClient } from "@/lib/chats/db";

const pending = new Map<string, Promise<void>>();

// Serializa las operaciones en este proceso. Entre instancias manda la versión de la base.
export async function queueTags<T>(id: string, work: () => Promise<T>): Promise<T> {
  const previous = pending.get(id);
  const task = previous ? previous.then(work) : work();
  const done = task.then(() => {}, () => {});
  pending.set(id, done);
  try { return await task; }
  finally { if (pending.get(id) === done) pending.delete(id); }
}

export async function mirrorTags(db: ChatsClient, row: { id: string; tags_synced_at: string | null },
  contactId: string, tags: string[], latest: () => Promise<string[]>) {
  let version = row.tags_synced_at;
  for (let attempt = 0; attempt < 2; attempt++) {
    const write = db.from("conversations")
      .update({ zernio_contact_id: contactId, tags, tags_synced_at: new Date(Math.max(Date.now(), version ? Date.parse(version) + 1 : 0)).toISOString() })
      .eq("id", row.id);
    const { data, error } = await (version ? write.eq("tags_synced_at", version) : write.is("tags_synced_at", null))
      .select("tags,tags_synced_at").maybeSingle();
    if (data && !error) return data;
    if (error || attempt) break;
    const check = await db.from("conversations").select("tags,tags_synced_at,zernio_contact_id").eq("id", row.id).maybeSingle();
    if (!check.data || (check.data.zernio_contact_id && check.data.zernio_contact_id !== contactId)) break;
    version = check.data.tags_synced_at;
    // Un webhook pudo llegar primero. Nunca repetir el PATCH externo.
    tags = await latest();
    if (check.data.zernio_contact_id && tags.length === check.data.tags.length && tags.every(tag => check.data!.tags.includes(tag))) {
      return { tags, tags_synced_at: version };
    }
  }
  return null;
}
