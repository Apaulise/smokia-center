import "server-only";

import type { ChatsClient } from "@/lib/chats/db";
import type { PilotMessage } from "@/lib/chats/pilot-data";
import { applyRoutingSignals, pilotAutoReplyDecision, type PilotDelivery, type PilotReview } from "@/lib/chats/pilot";
import { replyWindow } from "@/lib/chats/window";
import { listMessages, sendMessage } from "@/lib/chats/zernio";
import { decrypt } from "@/lib/crypto";

export async function deliverPilotReply(
  db: ChatsClient,
  account: { id: string; zernio_account_id: string },
  chatId: string,
  turn: { inbound: PilotMessage; alreadyAnswered: boolean },
  review: PilotReview,
  holdForTeam: boolean,
  confirmActive?: () => Promise<boolean>,
): Promise<PilotDelivery> {
  const decision = pilotAutoReplyDecision(review, turn, Date.now());
  if (holdForTeam && decision !== "skipped") return "waiting_for_team";
  if (decision !== "send") return decision;

  const [conversation, inbound, secret] = await Promise.all([
    db.from("conversations").select("zernio_conversation_id, tags").eq("id", chatId)
      .eq("channel_account_id", account.id).eq("status", "ACTIVA").maybeSingle(),
    db.from("messages").select("platform_message_id").eq("id", turn.inbound.id)
      .eq("conversation_id", chatId).eq("direction", "IN").eq("deleted", false).maybeSingle(),
    db.from("channel_secrets").select("api_key_encrypted").eq("channel_account_id", account.id).maybeSingle(),
  ]);
  const thread = conversation.data?.zernio_conversation_id;
  const expected = inbound.data?.platform_message_id;
  if (!conversation.data || !thread || !expected || !secret.data) return "delivery_unconfirmed";
  // El flujo puede haber terminado mientras el Hub analizaba el DM.
  const guarded = pilotAutoReplyDecision(applyRoutingSignals(review, conversation.data.tags), turn, Date.now());
  if (guarded !== "send") return guarded;

  try {
    const key = decrypt(secret.data.api_key_encrypted);
    const latest = (await listMessages(key, thread, { accountId: account.zernio_account_id, limit: 5 }))
      .find((message) => !message.isDeleted && message.deliveryStatus !== "failed");
    if (latest?.id !== expected || latest.direction !== "incoming" || replyWindow(turn.inbound.occurred_at).state !== "open") {
      return "skipped";
    }
    if (confirmActive && !await confirmActive()) return "skipped";
    const sent = await sendMessage(key, thread, {
      accountId: account.zernio_account_id,
      message: review.draft,
      idempotencyKey: `altab-instagram-pilot-${turn.inbound.id}`,
    });
    return sent.messageId ? "sent" : "delivery_unconfirmed";
  } catch {
    return "delivery_unconfirmed";
  }
}
