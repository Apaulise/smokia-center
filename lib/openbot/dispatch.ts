import "server-only";

import { send } from "@vercel/queue";
import { createAdminClient } from "@/lib/supabase/admin";
import { asChats } from "@/lib/chats/db";
import { recordAttentionCase } from "@/lib/chats/attention-queue";
import { decrypt, encrypt } from "@/lib/crypto";
import { active, beginHold, readHold, updateHold, type Scope } from "@/lib/openbot/holds";
import { eventBody, hasIntervention, hookKey, hookSchema, jobSchema, notifyOpenBot, shouldPause, type Job } from "@/lib/openbot/intervention";

const topic = "instagram-intervenir";

export async function paused(scope: Scope, tags: string[], inbound: string | null) {
  if (hasIntervention(tags)) return true;
  if (process.env.VERCEL_ENV !== "production") return false;
  return shouldPause(tags, (await readHold(createAdminClient(), scope)).hold, inbound);
}

async function accountFor(scope: Scope) {
  const db = asChats(createAdminClient());
  const { data, error } = await db.from("channel_accounts").select("team_id")
    .eq("id", scope.account).eq("owner_id", scope.owner).eq("channel", "INSTAGRAM").eq("status", "ACTIVA").maybeSingle();
  if (error) throw new Error("No se pudo verificar la cuenta.");
  return data;
}

async function enqueue(job: Job) {
  const payload = encrypt(JSON.stringify(job), topic);
  try {
    await send(topic, payload, { idempotencyKey: job.episode, retentionSeconds: 86400 });
  } catch {
    // Si el broker no confirma la publicación, usar el mismo ID de entrega.
    // Si también falla OpenBot, el webhook responde con error y se puede repetir.
    await processIntervention(payload);
    return;
  }
  await updateHold(createAdminClient(), job, h => active(h, job.episode) ? { ...h, queued: true } : null);
}

async function link(job: Job) {
  const db = createAdminClient();
  const { data, error } = await asChats(db).from("messages").select("id")
    .eq("owner_id", job.owner).eq("conversation_id", job.chat).eq("direction", "IN").eq("deleted", false)
    .order("occurred_at", { ascending: false }).limit(1).maybeSingle();
  if (error) throw new Error("No se pudo verificar el DM.");
  if (!data) return;
  if (!await recordAttentionCase({ ...job, kind: "review", draft: null, message: data.id,
    reason: "Zernio pidió intervención humana. El agente está en pausa.", tags: ["intervenir"] })) {
    throw new Error("No se pudo registrar la atención.");
  }
  await updateHold(db, job, h => active(h, job.episode) ? { ...h, linked: true } : null);
}

// Sólo desde el webhook firmado, la sincronización o una conversación autorizada por RLS.
export async function ensureIntervention(scope: Scope, newSignal: boolean) {
  if (process.env.VERCEL_ENV !== "production") return;
  const db = createAdminClient();
  const { data, error } = await asChats(db).from("conversations").select("tags,tags_synced_at,last_inbound_at")
    .eq("owner_id", scope.owner).eq("channel_account_id", scope.account).eq("id", scope.chat)
    .eq("channel", "INSTAGRAM").eq("status", "ACTIVA").maybeSingle();
  if (error) throw new Error("No se pudo comprobar la etiqueta.");
  if (!data || !hasIntervention(data.tags) || !await accountFor(scope)) return;
  const observed = data.tags_synced_at ?? new Date().toISOString();
  const hold = await updateHold(db, scope, prev => {
    // No notificar etiquetas históricas al desplegar o barrer toda la cuenta.
    if (!prev && !newSignal && (!data.last_inbound_at || Date.parse(data.last_inbound_at) < Date.now() - 86400000)) return null;
    return beginHold(prev, observed);
  });
  if (!hold || hold.released) return;
  const job = { ...scope, episode: hold.episode };
  const results = await Promise.allSettled([
    !hold.queued && !hold.accepted ? enqueue(job) : null,
    !hold.linked && data.last_inbound_at ? link(job) : null,
  ]);
  if (results.some(r => r.status === "rejected")) throw new Error("La derivación quedó pendiente.");
}

export async function processIntervention(payload: unknown) {
  if (process.env.VERCEL_ENV !== "production" || typeof payload !== "string") return;
  const job = jobSchema.parse(JSON.parse(decrypt(payload, topic)));
  const db = createAdminClient();
  const { hold } = await readHold(db, job);
  if (!active(hold, job.episode) || hold.accepted) return;
  const account = await accountFor(job);
  if (!account) return;
  const { data: conversation, error: failed } = await asChats(db).from("conversations").select("team_id")
    .eq("owner_id", job.owner).eq("channel_account_id", job.account).eq("id", job.chat).eq("status", "ACTIVA").maybeSingle();
  if (failed) throw new Error("No se pudo comprobar la conversación.");
  if (!conversation) return;
  const recipients = new Set([job.owner]);
  if (account.team_id && conversation.team_id === account.team_id) {
    const members = await db.from("team_members").select("owner_id").eq("team_id", account.team_id);
    if (members.error) throw new Error("No se pudo comprobar el equipo.");
    for (const member of members.data) recipients.add(member.owner_id);
  }
  const key = hookKey(job.account);
  const { data, error } = await db.from("settings").select("owner_id,value_encrypted").eq("key", key).in("owner_id", [...recipients]);
  if (error || !data.length) throw new Error("Falta conectar OpenBot.");
  const body = eventBody(job.chat, job.episode, hold.started);
  const results = await Promise.allSettled(data.map(async row => {
    const hook = hookSchema.parse(JSON.parse(decrypt(row.value_encrypted, row.owner_id + ":" + key)));
    if (!active((await readHold(db, job)).hold, job.episode)) return;
    await notifyOpenBot(hook, job.episode, body);
  }));
  for (const result of results) if (result.status === "rejected") throw result.reason;
  await updateHold(db, job, h => active(h, job.episode) ? { ...h, accepted: true } : null);
}
