import "server-only";

import { reviewInstagramChat } from "@/lib/chats/assistant-review";
import { sameMessageDate, suggestedFollowUpAt } from "@/lib/chats/attention";
import { applyRoutingSignals, pilotMeetingOpportunity, prioritizedSignals } from "@/lib/chats/pilot";
import type { ChatsClient } from "@/lib/chats/db";
import { decrypt } from "@/lib/crypto";
import { paused } from "@/lib/openbot/dispatch";
import { HUAWEI_MAAS_KEY_SETTING } from "@/lib/settings/constants";

/** Recibe la cuenta y el dueño resueltos por un webhook verificado, el cron o una lectura RLS. */
export async function runChatAssistant(
  db: ChatsClient,
  scope: { id: string; ownerId: string; accountId: string },
): Promise<"ready" | "skipped" | "error"> {
  const { data: conversation } = await db.from("conversations")
    .select("id, last_message_at, last_inbound_at, tags, follow_up_note")
    .eq("id", scope.id).eq("owner_id", scope.ownerId).eq("channel_account_id", scope.accountId)
    .eq("channel", "INSTAGRAM").eq("status", "ACTIVA").maybeSingle();
  if (!conversation?.last_inbound_at || !conversation.last_message_at) return "skipped";
  if (await paused({ chat: scope.id, account: scope.accountId, owner: scope.ownerId }, conversation.tags, conversation.last_inbound_at)) return "skipped";
  const source = conversation.last_message_at;
  const { data: enabled } = await db.from("channel_accounts").select("chat_assistant_enabled")
    .eq("id", scope.accountId).eq("owner_id", scope.ownerId).eq("status", "ACTIVA").maybeSingle();
  if (!enabled?.chat_assistant_enabled) return "skipped";

  const [{ data: secret }, { data: descending }] = await Promise.all([
    db.from("settings").select("value_encrypted").eq("owner_id", scope.ownerId).eq("key", HUAWEI_MAAS_KEY_SETTING).maybeSingle(),
    db.from("messages").select("direction, origin, body, occurred_at").eq("conversation_id", scope.id)
      .eq("owner_id", scope.ownerId).eq("deleted", false)
      .or("delivery_status.is.null,delivery_status.neq.failed")
      .order("occurred_at", { ascending: false }).order("id", { ascending: false }).limit(18),
  ]);
  if (!secret || !descending?.length || !descending.some((message) => message.direction === "IN" && message.body?.trim())) {
    return "skipped";
  }
  const newest = descending[0];
  if (!sameMessageDate(newest.occurred_at, source)) return "skipped";

  try {
    const apiKey = decrypt(secret.value_encrypted);
    const { data: claim, error } = await db.rpc("chat_assistant_claim", { p_conversation: scope.id, p_source_at: source });
    if (error || !claim) return error ? "error" : "skipped";
    const history = descending.slice().reverse().map(({ direction, origin, body }) => ({
      direction, origin, text: body?.slice(0, 650) ?? "[mensaje sin texto]",
    }));
    const start = performance.now();
    const proposal = await reviewInstagramChat(apiKey, {
      etiquetasVigentes: prioritizedSignals(conversation.tags),
      notaInterna: conversation.follow_up_note?.slice(0, 280) ?? null,
      mensajes: history,
    });
    console.info("inbox.assistant", { modelMs: Math.round(performance.now() - start), sinceMessageMs: Date.now() - Date.parse(source) });
    const result = applyRoutingSignals({
      ...proposal, meetingEvidence: pilotMeetingOpportunity(proposal, newest),
    }, conversation.tags);
    const followAt = result.decision === "follow_up" && newest.direction === "OUT"
      ? suggestedFollowUpAt(source, conversation.last_inbound_at)
      : null;
    const decision = result.decision === "review" || result.decision === "reply" && newest.direction !== "IN"
      || result.decision === "follow_up" && !followAt ? "wait" : result.decision;
    // Las señales operativas siguen en conversations.tags. La revisión guarda sólo categorías comerciales.
    const tags = result.tags.filter(tag => ["curioso", "negocio", "agenda"].includes(tag));
    if (tags.includes("negocio") || tags.includes("agenda")) {
      const curious = tags.indexOf("curioso");
      if (curious >= 0) tags.splice(curious, 1);
    }
    if (followAt) tags.push("seguimiento");
    const { error: saveError } = await db.from("chat_assistant_reviews").update({
      decision,
      reason: result.reason,
      draft: decision === "reply" || decision === "follow_up" ? result.draft || null : null,
      tags,
      follow_up_at: followAt,
    }).eq("conversation_id", scope.id).eq("claim_id", claim);
    return saveError ? "error" : "ready";
  } catch {
    console.warn("inbox.assistant", { outcome: "error", sinceMessageMs: Date.now() - Date.parse(source) });
    return "error";
  }
}

/** Recupera hilos recientes si el webhook se perdió o la cuenta acaba de activar el asistente. */
export async function recoverChatAssistantReviews(db: ChatsClient) {
  const { data: accounts } = await db.from("channel_accounts").select("id")
    .eq("chat_assistant_enabled", true).eq("channel", "INSTAGRAM").eq("status", "ACTIVA");
  if (!accounts?.length) return;
  const { data: candidates } = await db.from("conversations").select("id, owner_id, channel_account_id, last_message_at")
    .in("channel_account_id", accounts.map(({ id }) => id)).eq("channel", "INSTAGRAM").eq("status", "ACTIVA")
    .not("last_inbound_at", "is", null).gte("last_message_at", new Date(Date.now() - 72 * 3_600_000).toISOString())
    .order("last_message_at", { ascending: false }).limit(30);
  if (!candidates?.length) return;
  const { data: reviews } = await db.from("chat_assistant_reviews").select("conversation_id, source_at, decision")
    .in("conversation_id", candidates.map(({ id }) => id));
  const byId = new Map(reviews?.map((review) => [review.conversation_id, review]));
  const pending = candidates.filter((candidate) => {
    const review = byId.get(candidate.id);
    return !review?.decision || !sameMessageDate(review.source_at, candidate.last_message_at);
  }).slice(0, 3);
  await Promise.all(pending.map(({ id, owner_id, channel_account_id }) =>
    runChatAssistant(db, { id, ownerId: owner_id, accountId: channel_account_id }),
  ));
}
