import type { SupabaseClient } from "@supabase/supabase-js";

import { commentAutomationForAccount, selectCommentAttributions } from "@/lib/chats/content-attribution-source";
import type { AccountContext } from "@/lib/chats/ingest";
import { ZernioError, getPostCommentEvidence, listCommentAutomationLogs, listCommentAutomations } from "@/lib/chats/zernio";

const RECENT_AUTOMATIONS = 12;
const HISTORICAL_BATCH = 4;
const CONCURRENCY = 4;
const SYNC_BUDGET_MS = 12_000;

export async function syncContentAttribution(db: SupabaseClient, account: AccountContext, apiKey: string) {
  if (account.channel !== "INSTAGRAM") return;
  const signal = AbortSignal.timeout(SYNC_BUDGET_MS);
  const all = (await listCommentAutomations(apiKey, signal)).flatMap((raw) => {
    const automation = commentAutomationForAccount(raw, account.zernioAccountId);
    return automation ? [automation] : [];
  });
  const recent = all.slice(0, RECENT_AUTOMATIONS);
  const historical = all.slice(RECENT_AUTOMATIONS);
  const day = Math.floor(Date.now() / 86_400_000);
  const start = (day % Math.max(1, Math.ceil(historical.length / HISTORICAL_BATCH))) * HISTORICAL_BATCH;
  const batch = [...recent, ...historical.slice(start, start + HISTORICAL_BATCH)];
  const cachedPostComments = new Map<string, ReturnType<typeof getPostCommentEvidence>>();

  for (let offset = 0; offset < batch.length && !signal.aborted; offset += CONCURRENCY) {
    const results = await Promise.allSettled(batch.slice(offset, offset + CONCURRENCY).map(async (automation) => {
      const logs = await listCommentAutomationLogs(apiKey, automation.id, signal);
      if (!logs.length) return [];
      let comments = cachedPostComments.get(automation.platformPostId);
      if (!comments) {
        comments = getPostCommentEvidence(apiKey, account.zernioAccountId, automation.platformPostId, signal);
        cachedPostComments.set(automation.platformPostId, comments);
      }
      const { ids, permalink, caption } = await comments;
      return selectCommentAttributions(automation, logs, ids, account.zernioAccountId)
        .map((entry) => ({ ...entry, post_permalink: permalink, post_caption: caption }));
    }));
    const rows = results.flatMap((result) => result.status === "fulfilled" ? result.value : [])
      .map((entry) => ({ ...entry, channel_account_id: account.id }));
    if (rows.length) {
      const { error } = await db.from("instagram_content_touches").upsert(rows, {
        onConflict: "channel_account_id,provider_id",
        ignoreDuplicates: true,
      });
      if (error) throw new Error(error.code);
    }
    if (results.some((result) => result.status === "rejected"
      && result.reason instanceof ZernioError && result.reason.status === 429)) return;
  }
}
