import { decrypt, encrypt } from "@/lib/crypto";
import type { ChatsClient } from "@/lib/chats/db";
import { syncChannelAccount, type AccountContext, type SyncResult } from "@/lib/chats/ingest";

type Progress = { cursor: string; resume: number; attempts: number };
const running = new Set<string>();

/** Sólo desde servidor con la cuenta ya autorizada. Nunca publica el cursor al navegador. */
export async function repairHistory(db: ChatsClient, account: AccountContext, apiKey: string, recent: SyncResult) {
  if (!recent.nextCursor || recent.error || recent.rateLimited || running.has(account.id)) return;
  running.add(account.id);
  const key = "zernio_history_" + account.id;
  const aad = account.ownerId + ":" + key;
  try {
    const { data, error } = await db.from("settings").select("value_encrypted")
      .eq("owner_id", account.ownerId).eq("key", key).maybeSingle();
    if (error) throw error;
    const progress: Progress = data ? JSON.parse(decrypt(data.value_encrypted, aad))
      : { cursor: recent.nextCursor, resume: 0, attempts: 0 };
    if (progress.resume > Date.now()) return;
    const result = await syncChannelAccount(db, account, apiKey, {
      cursor: progress.cursor, historical: true, maxFetches: 5,
    });
    const repeat = result.rateLimited || Boolean(result.error) || result.pending > 0;
    // Releer una página parcial. Si un hilo falla persistentemente, volver a él en el próximo ciclo.
    const stay = repeat && (result.rateLimited || progress.attempts < 24);
    const next: Progress = {
      cursor: stay ? progress.cursor : result.nextCursor || recent.nextCursor,
      resume: Date.now() + Math.max(60, result.retryAfter ?? 0, !stay && !result.nextCursor ? 3600 : 0) * 1000,
      attempts: stay ? progress.attempts + 1 : 0,
    };
    const saved = await db.from("settings").upsert({
      owner_id: account.ownerId, key, value_encrypted: encrypt(JSON.stringify(next), aad),
    }, { onConflict: "owner_id,key" });
    if (saved.error) throw saved.error;
    console.info("inbox.history", { imported: result.messages, pending: result.pending, rateLimited: result.rateLimited, error: !!result.error });
  } catch {
    console.warn("inbox.history: recuperación pendiente");
  } finally {
    running.delete(account.id);
  }
}
