// Etiquetas de Zernio espejadas en `conversations.tags` y ejecuciones de los
// workflows de cada pieza (§1.26).
//
// ⚠️ Las llama el webhook con SERVICE ROLE (y el cron): igual que en
// lib/chats/ingest.ts, el aislamiento depende de que TODA query filtre por el
// owner de la cuenta que resolvió el webhook y nunca por algo del body. Los
// eventos de etiquetas y de ejecuciones no traen la cuenta: el owner sale del
// secreto con el que se validó la firma (app/api/zernio/webhook/route.ts), y
// acá sólo se tocan conversaciones de las cuentas de ESE owner.
//
// Zernio es la fuente de verdad: un evento es una señal y se vuelve a pedir el
// contacto entero, así que reenvíos y desorden no dejan el set mal.

import type { ChatsClient } from "@/lib/chats/db";
import type { AccountContext, IngestResult } from "@/lib/chats/ingest";
import { contactPages, getContact, getContactChannels, ZernioError } from "@/lib/chats/zernio";
import { readById } from "@/lib/chats/pages";
import { hasIntervention } from "@/lib/openbot/intervention";

function sameTags(a: string[], b: string[]) {
  const left = new Set(a);
  return left.size === new Set(b).size && b.every(tag => left.has(tag));
}

export type TagSyncResult = {
  checkedAt: string;
  conversations: number;
  contacts: number;
  matched: number;
  updated: number;
  unresolved: number;
  error: string | null;
};

const columns = "id, channel_account_id, participant_external_id, zernio_contact_id, tags, tags_synced_at";
type Ref = Pick<import("@/lib/chats/db").ConversationRow,
  "id" | "channel_account_id" | "participant_external_id" | "zernio_contact_id" | "tags" | "tags_synced_at">;

async function checkIntervention(owner: string, row: Ref, tags: string[]) {
  if (!hasIntervention(tags) || process.env.VERCEL_ENV !== "production") return;
  const { ensureIntervention } = await import("@/lib/openbot/dispatch");
  await ensureIntervention({ owner, account: row.channel_account_id, chat: row.id }, !hasIntervention(row.tags));
}

async function saveTags(db: ChatsClient, ownerId: string, row: Ref, contactId: string, tags: string[]) {
  // No pisar una edición manual o un webhook que ganó la carrera al barrido.
  const write = db.from("conversations")
    .update({ zernio_contact_id: contactId, tags, tags_synced_at: new Date().toISOString() })
    .eq("id", row.id).eq("owner_id", ownerId).eq("channel_account_id", row.channel_account_id);
  const guarded = row.tags_synced_at ? write.eq("tags_synced_at", row.tags_synced_at) : write.is("tags_synced_at", null);
  const { data, error } = await guarded.select("id").maybeSingle();
  if (data && !error) await checkIntervention(ownerId, row, tags);
  return !error && !!data;
}

/** Revisa todas las páginas de ambas fuentes. Ningún error parcial cuenta como éxito. */
export async function syncContactTags(db: ChatsClient, account: AccountContext, apiKey: string): Promise<TagSyncResult> {
  const report: TagSyncResult = { checkedAt: new Date().toISOString(), conversations: 0, contacts: 0, matched: 0, updated: 0, unresolved: 0, error: null };
  try {
    const rows = await readById<Ref>(async (cursor, size) => {
      let query = db.from("conversations").select(columns)
        .eq("owner_id", account.ownerId).eq("channel_account_id", account.id).order("id").limit(size);
      if (cursor) query = query.gt("id", cursor);
      const { data, error } = await query;
      if (error) throw error;
      return data;
    });
    report.conversations = rows.length;
    const byId = new Map(rows.filter(row => row.zernio_contact_id).map(row => [row.zernio_contact_id, row]));
    const byParticipant = new Map(rows.filter(row => row.participant_external_id).map(row => [row.participant_external_id, row]));
    const seen = new Set<string>();
    let backfill = 100;
    for await (const contacts of contactPages(apiKey, account.zernioAccountId, account.channel.toLowerCase())) {
      report.contacts += contacts.length;
      const writes: Array<() => Promise<void>> = [];
      for (const contact of contacts) {
        const row = byId.get(contact.id) ?? byParticipant.get(contact.platformIdentifier);
        if (!row) {
          if (contact.tags.length) report.unresolved++;
          continue;
        }
        if (seen.has(row.id) || (row.zernio_contact_id && row.zernio_contact_id !== contact.id)
          || (row.participant_external_id && contact.platformIdentifier && row.participant_external_id !== contact.platformIdentifier)) {
          report.unresolved++;
          continue;
        }
        seen.add(row.id);
        report.matched++;
        // Completar también los contactos sin etiquetas, en lotes acotados por barrido.
        if (sameTags(row.tags, contact.tags) && (row.zernio_contact_id || (!contact.tags.length && !backfill))) {
          if (hasIntervention(contact.tags)) writes.push(() => checkIntervention(account.ownerId, row, contact.tags));
          continue;
        }
        if (!row.zernio_contact_id && !contact.tags.length) backfill--;
        writes.push(async () => {
          if (await saveTags(db, account.ownerId, row, contact.id, contact.tags)) report.updated++;
          else report.unresolved++;
        });
      }
      for (let i = 0; i < writes.length; i += 5) await Promise.all(writes.slice(i, i + 5).map(write => write()));
    }
    report.unresolved += rows.filter(row => row.tags.length && !seen.has(row.id)).length;
  } catch {
    report.error = "No se pudo completar la revisión de etiquetas.";
  }
  return report;
}

/** El contacto puede pertenecer a varias cuentas. Cruzar siempre cuenta + identificador. */
async function findByContact(db: ChatsClient, ownerId: string, accounts: AccountContext[], contactId: string, apiKey: string) {
  const base = () => db.from("conversations").select(columns).eq("owner_id", ownerId);
  const { data, error } = await base().in("channel_account_id", accounts.map(a => a.id)).eq("zernio_contact_id", contactId);
  if (error) throw error;
  if (data.length) return data;
  const channels = await getContactChannels(apiKey, contactId);
  const found = new Map<string, Ref>();
  for (const channel of channels) {
    const account = accounts.find(a => a.zernioAccountId === channel.accountId);
    if (!account || !channel.platformIdentifier || channel.platform?.toUpperCase() !== account.channel) continue;
    const result = await base().eq("channel_account_id", account.id).eq("participant_external_id", channel.platformIdentifier);
    if (result.error) throw result.error;
    for (const row of result.data) {
      if (row.zernio_contact_id && row.zernio_contact_id !== contactId) throw new Error("Contacto ambiguo.");
      found.set(row.id, row);
    }
  }
  return [...found.values()];
}

export async function applyContactTagEvent(db: ChatsClient, accounts: AccountContext[], apiKey: string, contactId: string): Promise<IngestResult> {
  const ownerId = accounts[0]?.ownerId;
  if (!ownerId) return { ok: true, changed: false };
  try {
    const rows = await findByContact(db, ownerId, accounts.filter(a => a.ownerId === ownerId), contactId, apiKey);
    if (!rows.length) return { ok: true, changed: false };
    const contact = await getContact(apiKey, contactId);
    if (contact.id !== contactId) throw new Error("Contacto incorrecto.");
    let changed = false;
    for (const row of rows) {
      if (row.zernio_contact_id === contactId && sameTags(row.tags, contact.tags)) {
        await checkIntervention(ownerId, row, contact.tags);
        continue;
      }
      if (!await saveTags(db, ownerId, row, contactId, contact.tags)) throw new Error("Actualización concurrente.");
      changed = true;
    }
    return { ok: true, changed };
  } catch (error) {
    if (error instanceof ZernioError && error.status === 404) return { ok: true, changed: false };
    return { ok: false, error: "No se pudieron actualizar las etiquetas de Zernio." };
  }
}

/** Las etiquetas son del contacto, aunque el flujo no se haya creado en ALTAB. */
export async function syncWorkflowTags(
  db: ChatsClient, accounts: AccountContext[], apiKey: string,
  event: Extract<import("@/lib/chats/webhook").ParsedWebhook, { kind: "workflow_run" }>,
): Promise<IngestResult> {
  const owner = accounts[0]?.ownerId;
  if (!owner || event.status === "running") return { ok: true, changed: false };
  let contactId = event.contactId;
  if (!contactId && event.conversationId) {
    const { data, error } = await db.from("conversations").select("zernio_contact_id")
      .eq("owner_id", owner).in("channel_account_id", accounts.filter(a => a.ownerId === owner).map(a => a.id))
      .eq("zernio_conversation_id", event.conversationId).maybeSingle();
    if (error) return { ok: false, error: "No se pudo localizar el contacto del flujo." };
    contactId = data?.zernio_contact_id ?? null;
  }
  if (!contactId) return { ok: true, changed: false };
  return applyContactTagEvent(db, accounts, apiKey, contactId);
}

/**
 * Registra una ejecución del workflow de una pieza (§1.26 sub-paso 4). Sólo
 * cuenta las de workflows que SmokIA creó para una pieza de este owner: los
 * demás workflows de la cuenta se ignoran. Si la ejecución trae la
 * conversación, la marca como "llegó por esta pieza" (sólo la primera vez).
 */
export async function recordWorkflowRun(
  db: ChatsClient,
  accounts: AccountContext[],
  event: { workflowId: string; executionId: string; status: "running" | "completed" | "failed"; conversationId: string | null; occurredAt: string },
): Promise<IngestResult> {
  const ownerId = accounts[0]?.ownerId;
  if (!ownerId) return { ok: true, changed: false };
  const accountIds = accounts.filter((account) => account.ownerId === ownerId).map((account) => account.id);

  const { data: automation, error } = await db
    .from("content_automations")
    .select("id, channel_account_id")
    .eq("owner_id", ownerId)
    .in("channel_account_id", accountIds)
    .eq("zernio_workflow_id", event.workflowId)
    .maybeSingle();
  if (error) return { ok: true, changed: false }; // Migración sin aplicar: no hay piezas que medir.
  if (!automation) return { ok: true, changed: false };

  const { data: changed, error: writeError } = await db.rpc("record_content_workflow_run", {
    p_owner: ownerId,
    p_automation: automation.id,
    p_execution: event.executionId,
    p_conversation_id: event.conversationId,
    p_status: event.status,
    p_at: event.occurredAt,
  });
  if (writeError) return { ok: false, error: "No se pudo registrar la ejecución." };
  return { ok: true, changed: Boolean(changed) };
}
