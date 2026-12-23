import { createClient } from "@supabase/supabase-js";
import { z } from "zod";

import { pilotModelRequest, pilotProposal } from "@/lib/chats/assistant-review";
import { handoffReason } from "@/lib/chats/attention-case";
import { recordAttentionCase } from "@/lib/chats/attention-queue";
import { asChats } from "@/lib/chats/db";
import { isChatPilot, pilotAutoReplyEnabled, pilotRevision, pilotTrialChatIds, pilotUnattendedInbound } from "@/lib/chats/pilot";
import { checkNewAutomatedConversation, pilotConversations, readPilotCandidates, readPilotMessages, readPilotResource } from "@/lib/chats/pilot-data";
import { deliverPilotReply } from "@/lib/chats/pilot-delivery";
import { HOSTED_PILOT_KEY, hostedPilotBinding, hostedPilotConfig, type HostedPilotConfig } from "@/lib/chats/pilot-hosted";
import { finalizePilotReview, pilotReviewContext } from "@/lib/chats/pilot-review-context";
import { readPilotFeedback } from "@/lib/chats/pilot-training-store";
import { decrypt, safeEqual } from "@/lib/crypto";
import { paused } from "@/lib/openbot/dispatch";
import type { Database } from "@/lib/supabase/database.types";

const messageId = z.uuid();
const submission = z.object({ chatId: z.uuid().optional(), messageId, review: pilotProposal, holdForTeam: z.boolean().optional() });
const ZERNIO_HEAD_START_MS = 25_000;

function reply(data: unknown, status = 200, headers?: Record<string, string>) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

async function readScope(request: Request) {
  const local = isChatPilot();
  if (!local && process.env.ALTAB_AI_HUB_HOSTED_ENABLED !== "true") return reply(null, 404);
  const { CHAT_PILOT_INSTAGRAM_HANDLE: handle,
    CHAT_PILOT_HUB_TOKEN: token, CHAT_PILOT_HUB_READ_KEY: localKey, SUPABASE_SERVICE_ROLE_KEY: hostedKey,
    NEXT_PUBLIC_SUPABASE_URL: url } = process.env;
  const key = local ? localKey : hostedKey;
  const authorization = request.headers.get("authorization") ?? "";
  const ownerId = request.headers.get("x-altab-instagram-owner");
  if (!key || !url) return reply(null, 404);
  if (local && (!handle || !token || !safeEqual(authorization, `Bearer ${token}`))) return reply(null, 401);
  if (!local && (!z.uuid().safeParse(ownerId).success || !/^Bearer [A-Za-z0-9._~-]{32,256}$/.test(authorization))) return reply(null, 404);
  const origin = new URL(url).origin;
  const db = asChats(createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch(input, init) {
        const target = new URL(input instanceof Request ? input.url : input);
        const method = init?.method ?? (input instanceof Request ? input.method : "GET");
        if (target.origin !== origin || !target.pathname.startsWith("/rest/v1/") || method !== "GET") {
          throw new Error("El puente de Instagram solo permite lecturas.");
        }
        return fetch(input, { ...init, cache: "no-store", redirect: "error" });
      },
    },
  }));
  let hosted: HostedPilotConfig | null = null;
  if (!local && ownerId) {
    const { data: stored, error: lookupError } = await db.from("settings").select("value_encrypted")
      .eq("owner_id", ownerId).eq("key", HOSTED_PILOT_KEY).maybeSingle();
    if (lookupError) return reply(null, 503);
    if (!stored) return reply(null, 404);
    try {
      hosted = hostedPilotConfig.parse(JSON.parse(decrypt(stored.value_encrypted, hostedPilotBinding(ownerId))));
    } catch {
      return reply(null, 404);
    }
    if (hosted.mode === "off" || !safeEqual(authorization, `Bearer ${hosted.token}`)) return reply(null, 404);
  }
  const chatIds = hosted ? [hosted.chatId] : pilotTrialChatIds();
  if (!chatIds.length || chatIds.length > 100) return reply(null, 404);
  const accounts = db.from("channel_accounts").select("id,owner_id,zernio_account_id").eq("channel", "INSTAGRAM").eq("status", "ACTIVA");
  const { data: account, error } = await (hosted && ownerId
    ? accounts.eq("owner_id", ownerId).eq("id", hosted.accountId)
    : accounts.eq("handle", handle!)).maybeSingle();
  if (error) return reply(null, 503);
  if (!account) return reply(null, 404);
  const newChatsFrom = hosted?.scope === "new_chats" ? hosted.newChatsFrom : undefined;
  const canAutoReply = (chatId: string, inboundAt: string) => hosted
    ? hosted.mode === "auto" && (newChatsFrom !== undefined || chatId === hosted.chatId)
      && Date.parse(inboundAt) >= Date.parse(hosted.autoFrom)
    : pilotAutoReplyEnabled(chatId, inboundAt);
  return { db, account, chatIds, canAutoReply, local, newChatsFrom,
    autoFrom: newChatsFrom ?? hosted?.autoFrom ?? process.env.CHAT_PILOT_AUTO_REPLY_FROM };
}

async function readSnapshot(scope: Exclude<Awaited<ReturnType<typeof readScope>>, Response>, expectedId: string | null, requestedChat?: string | null) {
  const { db, account, chatIds, newChatsFrom } = scope;
  const chatId = requestedChat ?? chatIds[0];
  if (!z.uuid().safeParse(chatId).success || (!newChatsFrom && !chatIds.includes(chatId))) return reply(null, 404);
  const { data: chat, error: chatError } = await pilotConversations(db, account.id).eq("id", chatId).maybeSingle();
  if (chatError) return reply(null, 503);
  if (!chat) return reply(null, 404);
  if (await paused({ account: account.id, owner: account.owner_id, chat: chatId }, chat.tags, chat.last_inbound_at)) {
    return expectedId ? reply(null, 409) : reply({ chatId, messageId: null, autoReply: false });
  }
  if (newChatsFrom && Date.parse(chat.created_at) < Date.parse(newChatsFrom)) return reply(null, expectedId ? 409 : 404);
  const { messages, error: messageError } = await readPilotMessages(db, chat.id, expectedId ? 24 : 8);
  if (messageError) return reply(null, 503);
  const turn = pilotUnattendedInbound(chat, messages, Date.now());
  const autoReply = Boolean(turn && scope.canAutoReply(chatId, turn.inbound.occurred_at));
  if (expectedId && (!turn || turn.inbound.id !== expectedId)) return reply(null, 409);
  if (newChatsFrom) {
    if (!turn) return reply(null, 409);
    const eligibility = await checkNewAutomatedConversation(db, account, chat, newChatsFrom, turn.inbound.occurred_at);
    if (eligibility === "unavailable") return reply(null, 503);
    if (eligibility === "excluded") return reply(null, 409);
  }
  if (!expectedId) {
    const ready = turn && (!autoReply || Date.now() - Date.parse(turn.inbound.occurred_at) >= ZERNIO_HEAD_START_MS);
    return reply({ chatId, messageId: ready ? turn.inbound.id : null, autoReply });
  }
  if (!turn || turn.inbound.id !== expectedId) return reply(null, 409);

  const [resource, feedback] = await Promise.all([
    readPilotResource(db, account.id, chat.source_automation_id),
    scope.local ? readPilotFeedback(account.id) : Promise.resolve([]),
  ]);
  const context = await pilotReviewContext(db, account.id, "hub-pilot", chat, messages, resource, feedback, true);
  const lastHumanReplyAt = messages.findLast((message) => message.direction === "OUT" && ["CRM", "APP"].includes(message.origin))?.occurred_at;
  return {
    chatId, turn, context, autoReply, lastHumanReplyAt, revision: pilotRevision(chat),
    autoReplySince: autoReply ? scope.autoFrom : undefined,
  };
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const expected = params.get("message");
  if (expected && !messageId.safeParse(expected).success) return reply(null, 400);
  const scope = await readScope(request);
  if (scope instanceof Response) return scope;
  if (params.get("candidates") === "1") {
    const cursor = params.get("cursor");
    if (cursor !== null && (!scope.newChatsFrom || !z.uuid().safeParse(cursor).success)) return reply(null, 400);
    const { candidates, error, nextCursor } = await readPilotCandidates(
      scope.db, scope.account.id, scope.chatIds, Date.now(), scope.newChatsFrom, cursor ?? undefined,
    );
    const ready = candidates.flatMap(({ chatId, messageId: id, inboundAt }) => {
      const autoReply = scope.canAutoReply(chatId, inboundAt);
      return !autoReply || Date.now() - Date.parse(inboundAt) >= ZERNIO_HEAD_START_MS
        ? [{ chatId, messageId: id, autoReply }] : [];
    });
    if (error) return reply(null, 503);
    return scope.newChatsFrom
      ? reply({ items: ready, nextCursor }, 200, { "X-Altab-Instagram-Scope": "automated-new-chats" })
      : reply(ready);
  }
  const snapshot = await readSnapshot(scope, expected, params.get("chat"));
  if (snapshot instanceof Response) return snapshot;
  return reply({
    chatId: snapshot.chatId, messageId: snapshot.turn.inbound.id,
    autoReply: snapshot.autoReply, autoReplySince: snapshot.autoReplySince, lastHumanReplyAt: snapshot.lastHumanReplyAt,
    request: pilotModelRequest({ ...snapshot.context, zernioRespondioAlUltimoDM: snapshot.turn.alreadyAnswered }),
  });
}

export async function POST(request: Request) {
  const data = submission.safeParse(await request.json().catch(() => null));
  if (!data.success) return reply(null, 400);
  const scope = await readScope(request);
  if (scope instanceof Response) return scope;
  const snapshot = await readSnapshot(scope, data.data.messageId, data.data.chatId);
  if (snapshot instanceof Response) return snapshot;
  const review = finalizePilotReview(data.data.review, snapshot.revision, snapshot.turn.inbound, snapshot.context, snapshot.turn);
  if (!snapshot.autoReply) return reply(review);

  const holdForTeam = data.data.holdForTeam === true;
  const started = performance.now();
  const delivery = await deliverPilotReply(scope.db, scope.account, snapshot.chatId, snapshot.turn, review, holdForTeam,
    scope.local ? undefined : async () => {
      const current = await readScope(request);
      return !(current instanceof Response) && current.account.id === scope.account.id
        && current.newChatsFrom === scope.newChatsFrom
        && current.canAutoReply(snapshot.chatId, snapshot.turn.inbound.occurred_at);
    });
  console.info("inbox.agent", {
    delivery, dispatchMs: Math.round(performance.now() - started),
    sinceInboundMs: Date.now() - Date.parse(snapshot.turn.inbound.occurred_at),
  });
  const meetingEvidence = holdForTeam || !review.tags.includes("agenda") ? null : review.meetingEvidence;
  const kind = handoffReason(delivery, meetingEvidence);
  if (!scope.local && !holdForTeam && kind) {
    await recordAttentionCase({
      account: scope.account.id, chat: snapshot.chatId, message: snapshot.turn.inbound.id, kind,
      reason: meetingEvidence || review.reason, draft: review.draft || null, tags: review.tags,
    }).catch(() => console.error("No se pudo registrar la derivación del piloto de Instagram."));
  }
  return reply({ ...review, delivery, meetingEvidence });
}
