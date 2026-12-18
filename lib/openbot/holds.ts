import { randomUUID } from "node:crypto";
import { decrypt, encrypt } from "@/lib/crypto";
import type { createAdminClient } from "@/lib/supabase/admin";
import { holdKey, holdSchema, type Hold, type Job } from "@/lib/openbot/intervention";

type Db = ReturnType<typeof createAdminClient>;
export type Scope = Omit<Job, "episode">;
type Snapshot = { raw: string | null; hold: Hold | null };

export async function readHold(db: Db, scope: Scope): Promise<Snapshot> {
  const key = holdKey(scope.account, scope.chat);
  const { data, error } = await db.from("settings").select("value_encrypted")
    .eq("owner_id", scope.owner).eq("key", key).maybeSingle();
  if (error) throw new Error("No se pudo verificar la pausa.");
  if (!data) return { raw: null, hold: null };
  const raw = data.value_encrypted;
  return { raw, hold: holdSchema.parse(JSON.parse(decrypt(raw, scope.owner + ":" + key))) };
}

// La clave única serializa la primera señal. El valor cifrado anterior funciona
// como versión para que un reintento nunca sobrescriba una reactivación.
export async function updateHold(db: Db, scope: Scope, change: (prev: Hold | null) => Hold | null) {
  const key = holdKey(scope.account, scope.chat);
  for (let attempt = 0; attempt < 5; attempt++) {
    const { raw, hold } = await readHold(db, scope);
    const next = change(hold);
    if (!next || next === hold) return hold;
    const value_encrypted = encrypt(JSON.stringify(next), scope.owner + ":" + key);
    const write = raw
      ? db.from("settings").update({ value_encrypted }).eq("owner_id", scope.owner).eq("key", key).eq("value_encrypted", raw)
      : db.from("settings").insert({ owner_id: scope.owner, key, value_encrypted });
    const { data, error } = await write.select("id").maybeSingle();
    if (data) return next;
    if (error && error.code !== "23505") break;
  }
  throw new Error("No se pudo guardar la pausa.");
}

export function beginHold(previous: Hold | null, observed: string) {
  if (previous && (!previous.released || Date.parse(previous.released) >= Date.parse(observed))) return previous;
  return { episode: randomUUID(), started: new Date(observed).toISOString(), queued: false, linked: false, accepted: false };
}

export function active(hold: Hold | null, episode: string): hold is Hold {
  return !!hold && hold.episode === episode && !hold.released;
}
