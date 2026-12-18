import "server-only";

import { asChats, type ChatsClient } from "@/lib/chats/db";
import { createAdminClient } from "@/lib/supabase/admin";
import { ensureIntervention, paused } from "@/lib/openbot/dispatch";
import { hasIntervention } from "@/lib/openbot/intervention";
import type { PilotMessage } from "@/lib/chats/pilot-data";
import { applyRoutingSignals, pilotAutoReplyDecision, type PilotDelivery, type PilotReview } from "@/lib/chats/pilot";
import { replyWindow } from "@/lib/chats/window";
import { getContact, listContacts, listMessages, sendMessage } from "@/lib/chats/zernio";
import { decrypt } from "@/lib/crypto";

export async function deliverPilotReply(
  db: ChatsClient,
  account: { id: string; owner_id: string; zernio_account_id: string },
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
    // Último control antes del POST. Un flujo puede poner la etiqueta mientras
    // el modelo prepara la respuesta, incluso antes de que llegue el webhook.
    const scope = { owner: account.owner_id, account: account.id, chat: chatId };
    const { data: current } = await db.from("conversations")
      .select("tags,tags_synced_at,zernio_contact_id,participant_external_id")
      .eq("id", chatId).eq("owner_id", scope.owner).eq("channel_account_id", account.id).eq("status", "ACTIVA").maybeSingle();
    if (!current) return "delivery_unconfirmed";
    if (hasIntervention(current.tags)) return "waiting_for_team";
    const contact = current.zernio_contact_id
      ? await getContact(key, current.zernio_contact_id)
      : (await listContacts(key, { accountId: account.zernio_account_id, platform: "instagram" })).contacts
        .find(c => c.platformIdentifier && c.platformIdentifier === current.participant_external_id);
    if (!contact || (current.zernio_contact_id && contact.id !== current.zernio_contact_id)) return "delivery_unconfirmed";
    if (hasIntervention(contact.tags)) {
      if (confirmActive && process.env.VERCEL_ENV === "production") {
        const update = asChats(createAdminClient()).from("conversations")
          .update({ tags: contact.tags, tags_synced_at: new Date().toISOString(), zernio_contact_id: contact.id })
          .eq("id", chatId).eq("owner_id", scope.owner).eq("channel_account_id", account.id);
        const { error } = await (current.tags_synced_at ? update.eq("tags_synced_at", current.tags_synced_at) : update.is("tags_synced_at", null));
        if (error) return "delivery_unconfirmed";
        await ensureIntervention(scope, true);
      }
      return "waiting_for_team";
    }
    if (await paused(scope, contact.tags, turn.inbound.occurred_at)) return "waiting_for_team";
    if (replyWindow(turn.inbound.occurred_at).state !== "open") return "skipped";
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
