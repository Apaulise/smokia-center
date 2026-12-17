import type { ChatsClient } from "@/lib/chats/db";
import type { AccountContext } from "@/lib/chats/ingest";
import { syncContactTags, type TagSyncResult } from "@/lib/chats/tags";
import { decrypt, encrypt } from "@/lib/crypto";

const keyFor = (account: AccountContext) => "zernio_tag_health_" + account.id;

// Se usa el cliente del dueño o el de servicio después de resolver el acceso del socio con RLS.
export async function readTagHealth(db: ChatsClient, account: AccountContext): Promise<TagSyncResult | null> {
  const key = keyFor(account);
  const { data } = await db.from("settings").select("value_encrypted")
    .eq("owner_id", account.ownerId).eq("key", key).maybeSingle();
  if (!data) return null;
  try {
    return JSON.parse(decrypt(data.value_encrypted, account.ownerId + ":" + key));
  } catch {
    return null;
  }
}

export async function reconcileTags(db: ChatsClient, account: AccountContext, apiKey: string) {
  const report = await syncContactTags(db, account, apiKey);
  const key = keyFor(account);
  try {
    const { error } = await db.from("settings").upsert({
      owner_id: account.ownerId, key,
      value_encrypted: encrypt(JSON.stringify(report), account.ownerId + ":" + key),
    }, { onConflict: "owner_id,key" });
    if (error) report.error ??= "No se pudo guardar el estado de etiquetas.";
  } catch {
    report.error ??= "No se pudo guardar el estado de etiquetas.";
  }
  if (report.error || report.unresolved) console.warn("zernio: revisión de etiquetas incompleta", report);
  return report;
}
